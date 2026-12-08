import { eq, inArray } from 'drizzle-orm';

import {
  auditLog,
  branches,
  claimEscalationAgreements,
  claimResponseRequests,
  claims,
  claimStageHistory,
  domainEvents,
  notificationDeliveries,
  user,
} from '../src/schema';
import { KS_TENANT_ID } from './s8-claim-restricted-rls.fixture';
import type { StatusFixture } from './wp11-claim-status-rls.fixture';

/** One synthetic office branch holding both staff users; a second branch nobody works in. */
export type BranchOffice = Readonly<{ branchId: string; otherBranchId: string }>;

export async function withBranchOffice(
  fixture: StatusFixture,
  run: (office: BranchOffice) => Promise<void>
) {
  const branchId = fixture.newId('case_change_branch');
  const otherBranchId = fixture.newId('case_change_other_branch');
  const staffIds = [fixture.staffId, fixture.peerStaffId];
  await fixture.adminDb
    .insert(branches)
    .values(
      [branchId, otherBranchId].map(id => ({ id, tenantId: KS_TENANT_ID, name: id, slug: id }))
    );
  try {
    await fixture.adminDb.update(user).set({ branchId }).where(inArray(user.id, staffIds));
    await run({ branchId, otherBranchId });
  } finally {
    await fixture.adminDb.update(user).set({ branchId: null }).where(inArray(user.id, staffIds));
    // Claims keep their branch until fixture cleanup deletes them; clear it so branches can go.
    await fixture.adminDb
      .update(claims)
      .set({ branchId: null })
      .where(inArray(claims.branchId, [branchId, otherBranchId]));
    await fixture.adminDb.delete(branches).where(inArray(branches.id, [branchId, otherBranchId]));
  }
}

/** A submitted-or-later claim in the office branch, assigned as given. */
export async function newBranchClaim(
  fixture: StatusFixture,
  office: BranchOffice,
  lifecycle: Parameters<StatusFixture['newClaim']>[0],
  staffId: string | null
) {
  const claimId = await fixture.newClaim(lifecycle, staffId);
  await fixture.adminDb
    .update(claims)
    .set({ branchId: office.branchId })
    .where(eq(claims.id, claimId));
  return claimId;
}

export async function loadCaseCommands() {
  const [
    { mintTestTenantAuthority },
    { changeClaimStatus },
    { saveRecoveryDecisionCore },
    { saveClaimEscalationAgreementCore },
    { saveSuccessFeeCollectionCore },
    { changeClaimAssignment },
  ] = await Promise.all([
    import('../src/testing/tenant-authority'),
    import('../../domain-claims/src/claims/change-status'),
    import('../../domain-claims/src/staff-claims/save-recovery-decision'),
    import('../../domain-claims/src/staff-claims/save-escalation-agreement'),
    import('../../domain-claims/src/staff-claims/save-success-fee-collection'),
    import('../../domain-claims/src/staff-claims/assign'),
  ]);
  return {
    mintTestTenantAuthority,
    changeClaimStatus,
    saveRecoveryDecisionCore,
    saveClaimEscalationAgreementCore,
    saveSuccessFeeCollectionCore,
    changeClaimAssignment,
  };
}

export type CaseCommands = Awaited<ReturnType<typeof loadCaseCommands>>;

/** A staff actor whose authority and session agree, as the action context builds them. */
export function staffActor(
  commands: CaseCommands,
  userId: string,
  tenantId: string,
  branchId: string | null
) {
  return {
    authority: commands.mintTestTenantAuthority(tenantId, { userId, role: 'staff', branchId }),
    session: { user: { id: userId, role: 'staff', tenantId, branchId } },
  };
}

export type StaffActor = ReturnType<typeof staffActor>;

export const agreementTerms = {
  decisionNextStatus: 'negotiation' as const,
  decisionReason: 'Member accepted the negotiation path.',
  feePercentage: 15,
  legalActionCapPercentage: 25,
  minimumFee: 25,
  paymentAuthorizationState: 'authorized' as const,
  termsVersion: '2026-12-v1',
};

export function runCaseCommand(
  commands: CaseCommands,
  command: 'status' | 'recovery' | 'agreement' | 'success_fee',
  actor: StaffActor,
  claimId: string
): Promise<{ ok: boolean; refusal: unknown }> {
  const settle = async (result: Promise<{ success: boolean; error?: string }>) => {
    const outcome = await result;
    return { ok: outcome.success, refusal: outcome.success ? null : outcome.error };
  };
  switch (command) {
    case 'status':
      return commands
        .changeClaimStatus(actor.authority, { claimId, toStatus: 'verification' }, { hostId: null })
        .then(result => ({ ok: result.ok, refusal: result.ok ? null : result.code }));
    case 'recovery':
      return settle(
        commands.saveRecoveryDecisionCore({ ...actor, claimId, decisionType: 'accepted' })
      );
    case 'agreement':
      return settle(
        commands.saveClaimEscalationAgreementCore({ ...actor, claimId, ...agreementTerms })
      );
    case 'success_fee':
      return settle(
        commands.saveSuccessFeeCollectionCore({
          ...actor,
          claimId,
          deductionAllowed: false,
          recoveredAmount: 400,
        })
      );
  }
}

/** Everything a case-changing command writes for the claim, read with the owner connection. */
/** Rows in a stable order, keeping their object shape. */
function sorted<T>(rows: T[]): T[] {
  return rows
    .map(row => ({ row, key: JSON.stringify(row) }))
    .sort((a, b) => a.key.localeCompare(b.key, 'en'))
    .map(({ row }) => row);
}

/**
 * Everything a case-changing command can write for the claim, read with the owner connection:
 * the whole claim row (both lifecycle states, version, assignment, timestamps), every agreement
 * and fee column, history, audits, domain events, notification deliveries and response requests.
 */
export async function caseWrites(fixture: StatusFixture, claimId: string) {
  const [claim] = await fixture.adminDb.select().from(claims).where(eq(claims.id, claimId));
  const agreements = await fixture.adminDb
    .select()
    .from(claimEscalationAgreements)
    .where(eq(claimEscalationAgreements.claimId, claimId));
  const history = await fixture.adminDb
    .select({ toStatus: claimStageHistory.toStatus })
    .from(claimStageHistory)
    .where(eq(claimStageHistory.claimId, claimId));
  const audits = await fixture.adminDb
    .select({ action: auditLog.action })
    .from(auditLog)
    .where(eq(auditLog.entityId, claimId));
  const events = await fixture.adminDb
    .select({ eventName: domainEvents.eventName })
    .from(domainEvents)
    .where(eq(domainEvents.entityId, claimId));
  const deliveries = await fixture.adminDb
    .select({ id: notificationDeliveries.id })
    .from(notificationDeliveries)
    .where(eq(notificationDeliveries.claimId, claimId));
  const requests = await fixture.adminDb
    .select()
    .from(claimResponseRequests)
    .where(eq(claimResponseRequests.claimId, claimId));
  return {
    claim,
    agreements: sorted(agreements),
    history: sorted(history),
    audits: audits.map(row => row.action).sort(),
    events: events.map(row => row.eventName).sort(),
    deliveries: sorted(deliveries),
    requests: sorted(requests),
  };
}

/** The scope refusal each command answers with: the same as for an unknown claim. */
export function scopeRefusal(command: 'status' | 'recovery' | 'agreement' | 'success_fee') {
  return command === 'status' ? 'not_found' : 'Claim not found or access denied';
}

/** Puts an accepted escalation agreement on the claim, saved by its assignee. */
export async function seedAcceptedAgreement(
  commands: CaseCommands,
  assignee: StaffActor,
  claimId: string
) {
  const saved = await runCaseCommand(commands, 'agreement', assignee, claimId);
  if (!saved.ok) throw new Error(`Agreement seed failed: ${String(saved.refusal)}`);
}

/** An assignment change by any actor; `staffId` null unassigns. Refusals are the command's codes. */
export async function runAssignment(
  commands: CaseCommands,
  actor: Pick<StaffActor, 'authority'>,
  claimId: string,
  staffId: string | null
): Promise<{ ok: boolean; refusal: unknown }> {
  const result = await commands.changeClaimAssignment(actor.authority, { claimId, staffId });
  return { ok: result.ok, refusal: result.ok ? null : result.code };
}
