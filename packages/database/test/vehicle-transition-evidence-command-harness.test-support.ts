import assert from 'node:assert/strict';
import { assertDisposableUrl } from '../src/disposable-client';
import type { TenantAuthority } from '../src/tenant-authority';
import { homeActor, homeTenant } from './claim-correspondence.fixture';
import type { CommandCase } from './vehicle-transition-evidence-command.fixture';
import { runSequentially } from './in-order';

export type Kind = 'vehicle_valuation_delta' | 'service_consent';
export const kinds: readonly Kind[] = ['vehicle_valuation_delta', 'service_consent'];
export const rejected = { success: false, error: 'transition_rejected' } as const;
export const refused = { success: false, error: 'VEHICLE_EVIDENCE_REFUSED' } as const;
export const advanced = {
  success: true,
  fromStatus: 'evaluation',
  lifecycleVersion: 1,
  status: 'negotiation',
} as const;

// The real restricted-login commands of one case, as the staff screen drives them: the version of
// the document is read first (what the form shows) and sent back with the attestation.
export async function openHarness(fixture: CommandCase, as?: TenantAuthority) {
  assert.equal(process.env.NODE_ENV, 'test');
  if (process.env.DATABASE_URL !== process.env.DATABASE_URL_RLS)
    throw new Error('Vehicle target mismatch');
  assertDisposableUrl(process.env.DATABASE_URL!);
  const [
    { claims, eq, sql },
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
  const authority =
    as ??
    mintTestTenantAuthority(homeTenant, {
      userId: homeActor,
      role: 'staff',
      branchId: null,
      purpose: 'session',
    });
  const candidates = () =>
    command.readAssignedVehicleCandidateDocuments({ authority, claimId: fixture.claimId });
  const versionOf = async (documentId = fixture.documentId) =>
    (await candidates()).find(candidate => candidate.id === documentId)?.version;
  return {
    authority,
    command,
    versionOf,
    candidates,
    // The (name, version) pair of the case document exactly as one read of the staff form gives it.
    shown: async () => {
      const found = (await candidates()).find(candidate => candidate.id === fixture.documentId);
      return found && { name: found.name, version: found.version };
    },
    // `held` runs after the transition wrote its status and before the transaction commits.
    advance: (held?: (result: unknown) => Promise<void>) =>
      withTenantAuthority(authority, async tx => {
        const result = await transition.transitionClaimStatusInTransaction(tx, {
          actor: { id: homeActor, role: 'staff' },
          tenantId: homeTenant,
          claimId: fixture.claimId,
          toStatus: 'negotiation',
          requiredWhereCondition: eq(claims.staffId, homeActor),
          hostId: null,
        });
        await held?.(result);
        return result;
      }),
    // `shown` is the version the staff member saw; by default the current one.
    record: async (kind: Kind, shown?: string) =>
      command.writeVehicleTransitionEvidence(authority, {
        action: 'record',
        claimId: fixture.claimId,
        documentId: fixture.documentId,
        documentVersion: shown ?? (await versionOf()),
        kind,
        attested: true,
      }),
    invalidate: (evidenceId: string) =>
      command.writeVehicleTransitionEvidence(authority, {
        action: 'invalidate',
        claimId: fixture.claimId,
        evidenceId,
      }),
    read: () =>
      command.readAssignedVehicleTransitionEvidence({ authority, claimId: fixture.claimId }),
    // The reference recorded for every row of the case, revoked rows included (runtime SELECT).
    recordedReferences: () =>
      withTenantAuthority(authority, async tx => {
        const rows = await tx.execute<{ reference: string | null }>(sql`
          select reference_id as reference from claim_transition_evidence
          where claim_id = ${fixture.claimId} order by recorded_at, id`);
        return rows.map(row => row.reference);
      }),
  };
}

export type Harness = Awaited<ReturnType<typeof openHarness>>;

export async function recordPair(harness: Harness) {
  const ids: string[] = [];
  await runSequentially(kinds, async kind => {
    const outcome = await harness.record(kind);
    assert.ok(outcome.success, JSON.stringify(outcome));
    ids.push(outcome.data.evidenceId);
  });
  return ids;
}
