import { injectClients, observedPair, resetClients } from './pool-proof.fixture';
import { openDisposableClient } from '../src/disposable-client';
import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { assertDisposableUrl } from '../src/disposable-client';
import { foreignActor, foreignTenant, homeActor, homeTenant } from './claim-correspondence.fixture';
import {
  scopedAssignee,
  scopedBranch,
  scopedNonAssignee,
} from './vehicle-transition-evidence-command.fixture';
import {
  proveChangedDocument,
  proveScopeRefusals,
} from './vehicle-transition-evidence-command-changed.test-support';
import type {
  ChildPhase,
  CommandCase,
  CommandCases,
  CommandReceipt,
} from './vehicle-transition-evidence-command.fixture';
import { proveLegacyRows } from './vehicle-transition-evidence-command-legacy.test-support';
import { proveRace } from './vehicle-transition-evidence-command-race.test-support';
import { runSequentially } from './in-order';

async function proveCommands(): Promise<CommandReceipt> {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.OFFICE_VEHICLE_COMMAND_PROOF);
  if (process.env.DATABASE_URL !== process.env.DATABASE_URL_RLS)
    throw new Error('Vehicle target mismatch');
  assertDisposableUrl(process.env.DATABASE_URL!);
  const cases: CommandCases = JSON.parse(process.env.OFFICE_VEHICLE_COMMAND_PROOF);
  const [
    { sql, claims, eq },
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
  const tenantId = homeTenant;
  const actorId = homeActor;
  const session = (tenant: string, userId: string, branchId: string | null = null) =>
    mintTestTenantAuthority(tenant, { userId, role: 'staff', branchId, purpose: 'session' });
  const authority = session(tenantId, actorId);
  const posture = await withTenantAuthority(authority, async tx => {
    const [row] = await tx.execute<{ role: string; superuser: boolean; bypass: boolean }>(sql`
      select current_user as role, rolsuper as superuser, rolbypassrls as bypass
      from pg_roles where rolname = current_user`);
    return row;
  });
  assert.deepEqual(
    { ...posture },
    { role: 'interdomestik_runtime_rls', superuser: false, bypass: false }
  );

  const advance = (claimId: string) =>
    withTenantAuthority(authority, tx =>
      transition.transitionClaimStatusInTransaction(tx, {
        actor: { id: actorId, role: 'staff' },
        tenantId,
        claimId,
        toStatus: 'negotiation',
        requiredWhereCondition: eq(claims.staffId, actorId),
        hostId: null,
      })
    );
  // A document that cannot be a witness has no shown version: a well-formed stand-in is refused.
  const unseen = `document-sha256:${'0'.repeat(64)}`;
  const versionOf = async (fixture: CommandCase) =>
    (
      await command.readAssignedVehicleCandidateDocuments({
        authority,
        claimId: fixture.claimId,
      })
    ).find(candidate => candidate.id === fixture.documentId)?.version ?? unseen;
  const record = async (
    fixture: CommandCase,
    kind: 'vehicle_valuation_delta' | 'service_consent'
  ) => {
    const outcome = await command.writeVehicleTransitionEvidence(authority, {
      action: 'record',
      claimId: fixture.claimId,
      documentId: fixture.documentId,
      documentVersion: await versionOf(fixture),
      kind,
      attested: true,
    });
    const caseName = Object.entries(cases).find(
      ([, entry]) => entry.claimId === fixture.claimId
    )?.[0];
    assert.ok(outcome.success, `${caseName}/${kind}: ${JSON.stringify(outcome)}`);
    return outcome.data.evidenceId;
  };
  const pair = async (fixture: CommandCase): Promise<[string, string]> => [
    await record(fixture, 'vehicle_valuation_delta'),
    await record(fixture, 'service_consent'),
  ];
  const assertNoTransition = async (fixture: CommandCase) => {
    await withTenantAuthority(authority, async tx => {
      const [claim] = await tx
        .select({
          state: claims.caseLifecycleState,
          recovery: claims.recoveryLifecycleState,
          version: claims.lifecycleVersion,
        })
        .from(claims)
        .where(eq(claims.id, fixture.claimId));
      assert.deepEqual(claim, { state: 'evaluation', recovery: 'not_started', version: 0 });
      const [counts] = await tx.execute<{ history: number; events: number }>(sql`
        select (select count(*)::integer from claim_stage_history where claim_id = ${fixture.claimId}) as history,
          (select count(*)::integer from domain_events where entity_id = ${fixture.claimId}) as events`);
      assert.deepEqual({ ...counts }, { history: 0, events: 0 });
    });
  };

  assert.deepEqual(await advance(cases.accepted.claimId), {
    success: false,
    error: 'transition_rejected',
  });
  await assertNoTransition(cases.accepted);
  const valuation = await record(cases.accepted, 'vehicle_valuation_delta');
  assert.deepEqual(await advance(cases.accepted.claimId), {
    success: false,
    error: 'transition_rejected',
  });
  await assertNoTransition(cases.accepted);
  const consent = await record(cases.accepted, 'service_consent');
  // Idempotent command replay must reuse the witness and does not add another audit row.
  assert.equal(await record(cases.accepted, 'service_consent'), consent);
  assert.deepEqual(await advance(cases.accepted.claimId), {
    success: true,
    fromStatus: 'evaluation',
    lifecycleVersion: 1,
    status: 'negotiation',
  });

  const revoked = await pair(cases.revoked);
  const invalidated = await command.writeVehicleTransitionEvidence(authority, {
    action: 'invalidate',
    claimId: cases.revoked.claimId,
    evidenceId: revoked[1],
  });
  assert.ok(invalidated.success, JSON.stringify(invalidated));
  assert.deepEqual(await advance(cases.revoked.claimId), {
    success: false,
    error: 'transition_rejected',
  });
  await assertNoTransition(cases.revoked);
  const readable = await command.readAssignedVehicleTransitionEvidence({
    authority,
    claimId: cases.revoked.claimId,
  });
  assert.deepEqual(
    readable.map(row => row.id),
    [revoked[0]]
  );

  const recordFailure = await command.writeVehicleTransitionEvidence(authority, {
    action: 'record',
    claimId: cases.auditRecord.claimId,
    documentId: cases.auditRecord.documentId,
    documentVersion: await versionOf(cases.auditRecord),
    kind: 'vehicle_valuation_delta',
    attested: true,
  });
  assert.deepEqual(recordFailure, { success: false, error: 'VEHICLE_EVIDENCE_WRITE_FAILED' });
  await assertNoTransition(cases.auditRecord);
  const auditRevoke = await pair(cases.auditRevoke);
  const revokeFailure = await command.writeVehicleTransitionEvidence(authority, {
    action: 'invalidate',
    claimId: cases.auditRevoke.claimId,
    evidenceId: auditRevoke[1],
  });
  assert.deepEqual(revokeFailure, { success: false, error: 'VEHICLE_EVIDENCE_WRITE_FAILED' });
  await assertNoTransition(cases.auditRevoke);
  const scoped = await proveScopeRefusals(command, cases.scoped, {
    assignee: session(homeTenant, scopedAssignee, scopedBranch),
    nonAssignee: session(homeTenant, scopedNonAssignee, scopedBranch),
    foreign: session(foreignTenant, foreignActor),
  });
  await runSequentially(['vehicle_valuation_delta', 'service_consent'] as const, async kind => {
    assert.deepEqual(
      await command.writeVehicleTransitionEvidence(authority, {
        action: 'record',
        claimId: cases.noncanonical.claimId,
        documentId: cases.noncanonical.documentId,
        documentVersion: unseen,
        kind,
        attested: true,
      }),
      { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' },
      `${kind}: an active same-case row with noncanonical provenance is not a witness`
    );
  });
  assert.deepEqual(
    await command.readAssignedVehicleTransitionEvidence({
      authority,
      claimId: cases.noncanonical.claimId,
    }),
    []
  );
  assert.deepEqual(await advance(cases.noncanonical.claimId), {
    success: false,
    error: 'transition_rejected',
  });
  await assertNoTransition(cases.noncanonical);
  await runSequentially(['vehicle_valuation_delta', 'service_consent'] as const, async kind => {
    assert.deepEqual(
      await command.writeVehicleTransitionEvidence(authority, {
        action: 'record',
        claimId: cases.padded.claimId,
        documentId: cases.padded.documentId,
        documentVersion: unseen,
        kind,
        attested: true,
      }),
      { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' },
      `${kind}: an unseen document version is never attested`
    );
  });
  assert.deepEqual(
    await command.readAssignedVehicleTransitionEvidence({
      authority,
      claimId: cases.padded.claimId,
    }),
    []
  );
  assert.deepEqual(await advance(cases.padded.claimId), {
    success: false,
    error: 'transition_rejected',
  });
  const padded = await pair(cases.padded);
  assert.deepEqual(await advance(cases.padded.claimId), {
    success: true,
    fromStatus: 'evaluation',
    lifecycleVersion: 1,
    status: 'negotiation',
  });
  await pair(cases.unicodePadded);
  assert.deepEqual(await advance(cases.unicodePadded.claimId), {
    success: true,
    fromStatus: 'evaluation',
    lifecycleVersion: 1,
    status: 'negotiation',
  });
  return {
    role: posture.role,
    passed: [
      'missing_pair',
      'partial_pair',
      'pair_allows_negotiation',
      'replay',
      'revoked_refuses',
      'record_audit_rollback',
      'revoke_audit_rollback',
      'same_branch_non_assignee_refused',
      'foreign_tenant_refused',
      'noncanonical_document_refused',
      'unseen_version_refused',
      'padded_category_admits_negotiation',
      'unicode_padded_category_admits_negotiation',
    ],
    evidence: { accepted: [valuation, consent], revoked, auditRevoke, scoped, padded },
  };
}

function runPhase(phase: ChildPhase | undefined) {
  if (phase === 'legacy') return proveLegacyRows();
  if (phase === 'race-first' || phase === 'race-second') return proveRace(phase);
  if (phase) return proveChangedDocument(phase);
  return proveCommands();
}

async function main() {
  const clients: postgres.Sql[] = [];
  try {
    const url = process.env.DATABASE_URL;
    if (!url || url !== process.env.DATABASE_URL_RLS) throw new Error('Vehicle target mismatch');
    try {
      assertDisposableUrl(url);
    } catch {
      throw new Error('pool-proof: disposable target refused');
    }
    const target = new URL(url);
    const admin = openDisposableClient(url, { max: 1, applicationName: 'vehicle_admin' });
    clients.push(admin);
    const rls = openDisposableClient(url, { max: 1, applicationName: 'vehicle_rls' });
    clients.push(rls);
    injectClients(
      admin,
      rls,
      decodeURIComponent(target.username),
      decodeURIComponent(target.pathname.slice(1))
    );
    const { assertRlsConnectionRoleReady } = await import('../src/db');
    await assertRlsConnectionRoleReady();
    await observedPair();
    const phase = process.env.OFFICE_VEHICLE_PHASE as ChildPhase | undefined;
    const receipt = await runPhase(phase);
    console.log(`VEHICLE_COMMAND_RESULT ${JSON.stringify(receipt)}`);
  } finally {
    await Promise.all(clients.map(client => client.end({ timeout: 5 })));
    await resetClients();
  }
}

void main().catch(error => {
  if (
    error instanceof Error &&
    /^pool-proof: (disposable target refused|aliased pools|queryClient(?:Admin|Rls) observed max [0-9]+, expected [0-9]+)$/u.test(
      error.message
    )
  )
    console.error(error.message);
  console.error('Vehicle proof refused during guarded setup or command');
  process.exitCode = 1;
});
