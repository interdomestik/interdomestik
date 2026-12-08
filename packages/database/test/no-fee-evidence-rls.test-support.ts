import { and, eq } from 'drizzle-orm';

import { auditLog, claimRecoveryNoFeeEvidence } from '../src/schema';
import { grantTablePrivileges } from './activity-access-rls.support';
import { grantColumnPrivileges } from './column-grants.support';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import type { StatusFixture } from './wp11-claim-status-rls.fixture';

export const role = quoteIdentifier(TEST_DB_ROLE);

export async function loadCommand() {
  const [{ mintTestTenantAuthority }, command] = await Promise.all([
    import('../src/testing/tenant-authority'),
    import('../../domain-claims/src/staff-claims/save-no-fee-evidence'),
  ]);
  return { mintTestTenantAuthority, ...command };
}

/** The no-fee writer's runtime grants (runtime-grants.md), revoked again after the test. */
export async function withNoFeeGrants(fixture: StatusFixture, run: () => Promise<void>) {
  const revokeInsert = await grantTablePrivileges(fixture.adminDb, [
    ['insert', 'claim_recovery_no_fee_evidence'],
  ]);
  let revokeColumns: (() => Promise<void>) | undefined;
  try {
    revokeColumns = await grantColumnPrivileges(fixture.adminDb, [
      [
        'update',
        'claim_recovery_no_fee_evidence',
        ['reason_code', 'reason', 'documented_by_id', 'documented_at', 'updated_at'],
      ],
    ]);
    await run();
  } finally {
    try {
      await revokeColumns?.();
    } finally {
      await revokeInsert();
    }
  }
}

export async function evidenceRows(fixture: StatusFixture, claimId: string) {
  const rows = await fixture.adminDb
    .select({
      reasonCode: claimRecoveryNoFeeEvidence.reasonCode,
      documentedById: claimRecoveryNoFeeEvidence.documentedById,
    })
    .from(claimRecoveryNoFeeEvidence)
    .where(eq(claimRecoveryNoFeeEvidence.claimId, claimId));
  return rows;
}

export async function noFeeAudits(fixture: StatusFixture, claimId: string) {
  const rows = await fixture.adminDb
    .select({ actorId: auditLog.actorId, metadata: auditLog.metadata })
    .from(auditLog)
    .where(and(eq(auditLog.entityId, claimId), eq(auditLog.action, 'claim.no_fee_evidence_saved')));
  // Two saves can share a millisecond; order by content (no_recovery sorts first).
  return rows.sort((a, b) =>
    JSON.stringify(a.metadata).localeCompare(JSON.stringify(b.metadata), 'en')
  );
}
