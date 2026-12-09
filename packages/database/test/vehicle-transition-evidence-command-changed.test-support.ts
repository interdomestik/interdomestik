import assert from 'node:assert/strict';
import { assertDisposableUrl } from '../src/disposable-client';
import type { TenantAuthority } from '../src/tenant-authority';
import { homeActor, homeTenant } from './claim-correspondence.fixture';
import type {
  ChangedPhase,
  CommandCase,
  CommandCases,
} from './vehicle-transition-evidence-command.fixture';

type Kind = 'vehicle_valuation_delta' | 'service_consent';
const kinds: readonly Kind[] = ['vehicle_valuation_delta', 'service_consent'];

// Owner rule 2026-12-09: a document changed after review needs a new review. The parent changes
// the document through the migration owner between the two phases.
export async function proveChangedDocument(phase: ChangedPhase) {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.equal(process.env.DATABASE_URL, process.env.DATABASE_URL_RLS);
  assertDisposableUrl(process.env.DATABASE_URL!);
  const fixture = (JSON.parse(process.env.OFFICE_VEHICLE_COMMAND_PROOF!) as CommandCases).changed;
  const [
    { claims, eq },
    { withTenantAuthority },
    { mintTestTenantAuthority },
    command,
    transition,
  ] = await Promise.all([
    import('../src/index'),
    import('../src/tenant-authority-context'),
    import('../src/testing/tenant-authority'),
    import('../../domain-claims/src/staff-claims/vehicle-transition-evidence'),
    import('../../domain-claims/src/claims/transition'),
  ]);
  const authority = mintTestTenantAuthority(homeTenant, {
    userId: homeActor,
    role: 'staff',
    branchId: null,
    purpose: 'session',
  });
  const advance = () =>
    withTenantAuthority(authority, tx =>
      transition.transitionClaimStatusInTransaction(tx, {
        actor: { id: homeActor, role: 'staff' },
        tenantId: homeTenant,
        claimId: fixture.claimId,
        toStatus: 'negotiation',
        requiredWhereCondition: eq(claims.staffId, homeActor),
        hostId: null,
      })
    );
  const record = (kind: Kind) =>
    command.writeVehicleTransitionEvidence(authority, {
      action: 'record',
      claimId: fixture.claimId,
      documentId: fixture.documentId,
      kind,
      attested: true,
    });
  const read = () =>
    command.readAssignedVehicleTransitionEvidence({ authority, claimId: fixture.claimId });
  const rejected = { success: false, error: 'transition_rejected' };
  const refused = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' };
  if (phase === 'record') {
    const ids: string[] = [];
    for (const kind of kinds) {
      const outcome = await record(kind);
      assert.ok(outcome.success, JSON.stringify(outcome));
      ids.push(outcome.data.evidenceId);
    }
    assert.deepEqual(
      (await read()).map(row => row.stale),
      [false, false]
    );
    return { phase, evidence: ids };
  }
  // The document row now differs from the version both witnesses recorded.
  assert.deepEqual(
    (await read())
      .map(row => ({ kind: row.kind, stale: row.stale }))
      .sort((a, b) => a.kind.localeCompare(b.kind)),
    [
      { kind: 'service_consent', stale: true },
      { kind: 'vehicle_valuation_delta', stale: true },
    ]
  );
  assert.deepEqual(await advance(), rejected, 'the transition reader ignores the stale pair');
  for (const kind of kinds) {
    assert.deepEqual(
      await record(kind),
      refused,
      `${kind}: a stale proof is not replayed or replaced`
    );
  }
  assert.deepEqual(await advance(), rejected);
  for (const row of await read()) {
    const outcome = await command.writeVehicleTransitionEvidence(authority, {
      action: 'invalidate',
      claimId: fixture.claimId,
      evidenceId: row.id,
    });
    assert.ok(outcome.success, JSON.stringify(outcome));
  }
  assert.deepEqual(await read(), []);
  assert.deepEqual(await advance(), rejected, 'invalidation alone never admits negotiation');
  const fresh: string[] = [];
  for (const kind of kinds) {
    const outcome = await record(kind);
    assert.ok(outcome.success, JSON.stringify(outcome));
    fresh.push(outcome.data.evidenceId);
  }
  assert.deepEqual(
    (await read()).map(row => row.stale),
    [false, false]
  );
  assert.deepEqual(await advance(), {
    success: true,
    fromStatus: 'evaluation',
    lifecycleVersion: 1,
    status: 'negotiation',
  });
  return { phase, evidence: fresh };
}

export async function proveScopeRefusals(
  command: typeof import('../../domain-claims/src/staff-claims/vehicle-transition-evidence'),
  fixture: CommandCase,
  authorities: Record<'assignee' | 'nonAssignee' | 'foreign', TenantAuthority>
) {
  const { claimId, documentId } = fixture;
  const record = (
    authority: TenantAuthority,
    kind: 'vehicle_valuation_delta' | 'service_consent'
  ) =>
    command.writeVehicleTransitionEvidence(authority, {
      action: 'record',
      claimId,
      documentId,
      kind,
      attested: true,
    });
  const seed = await record(authorities.assignee, 'vehicle_valuation_delta');
  assert.ok(seed.success, JSON.stringify(seed));
  const evidenceId = seed.data.evidenceId;
  assert.deepEqual(
    await command.readAssignedVehicleTransitionEvidence({
      authority: authorities.assignee,
      claimId,
    }),
    [{ id: evidenceId, kind: 'vehicle_valuation_delta', documentId, stale: false }]
  );
  const denied = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' };
  for (const authority of [authorities.nonAssignee, authorities.foreign]) {
    assert.deepEqual(await record(authority, 'service_consent'), denied);
    assert.deepEqual(
      await command.writeVehicleTransitionEvidence(authority, {
        action: 'invalidate',
        claimId,
        evidenceId,
      }),
      denied
    );
    assert.deepEqual(
      await command.readAssignedVehicleTransitionEvidence({ authority, claimId }),
      []
    );
  }
  return evidenceId;
}
