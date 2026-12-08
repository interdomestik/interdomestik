import { getTableName, type Table } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

// Explicit runner: pnpm db:rls:test:staff-detail (scripts/run-staff-detail-rls.mjs). Order #112.5:
// the recovery decision and escalation agreement actions take their idempotency key inside the
// command's transaction, after its locked assignment check and before any business write.
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/claim-notification-delivery-kick', () => ({
  kickClaimNotificationDeliveries: vi.fn(),
}));

/** Every insert, update and delete statement built during `run`, by table (a statement log). */
async function writesDuring<T>(run: () => Promise<T>) {
  const tables: string[] = [];
  const spies = (['insert', 'update', 'delete'] as const).map(method => {
    const original = PgDatabase.prototype[method];
    return vi.spyOn(PgDatabase.prototype, method).mockImplementation(function (
      this: unknown,
      table: Table
    ) {
      tables.push(`${method}:${getTableName(table)}`);
      return Reflect.apply(original, this, [table]);
    } as never);
  });
  try {
    return { result: await run(), tables };
  } finally {
    for (const spy of spies) spy.mockRestore();
  }
}

describe.skipIf(!enabled)('staff case-write idempotency under the restricted role', () => {
  it('refuses a colleague and a former assignee without a reservation, and keeps key owners', async () => {
    const adminUrl = process.env.E2E_DATABASE_URL!;
    expect(new URL(adminUrl).hostname).toBe('127.0.0.1');
    expect(new URL(process.env.DATABASE_URL_RLS!).username).not.toBe(new URL(adminUrl).username);
    vi.stubEnv('DATABASE_URL', adminUrl);

    const db = await import('@interdomestik/database');
    const { and, auditLog, branches, claimEscalationAgreements, claims } = db;
    const { commercialActionIdempotency, dbAdmin, domainEvents, eq, inArray } = db;
    const { notificationDeliveries, notifications, tenants, user } = db;
    const { assertRlsConnectionRoleReady } = await import('@interdomestik/database/db');
    await assertRlsConnectionRoleReady();
    const { mintTestTenantAuthority } =
      await import('@interdomestik/database/testing/tenant-authority');
    const { saveRecoveryDecisionCore } = await import('./save-recovery-decision.core');
    const { saveClaimEscalationAgreementCore } = await import('./save-escalation-agreement.core');

    const prefix = `case-write-replay-${process.env.S8_STAFF_DETAIL_RUN_TOKEN ?? Date.now()}`;
    const tenantId = `${prefix}-ks`;
    const branchId = `${prefix}-branch`;
    const [assigneeId, colleagueId, memberId] = ['assignee', 'colleague', 'member'].map(
      role => `${prefix}-${role}`
    );
    const claim = {
      decision: `${prefix}-decision`,
      agreement: `${prefix}-agreement`,
      ownOther: `${prefix}-own-other`,
      colleagues: `${prefix}-colleagues`,
    };
    const claimIds = Object.values(claim);
    const userIds = [assigneeId, colleagueId, memberId];
    const keys = (action: string) =>
      dbAdmin
        .select({ key: commercialActionIdempotency.idempotencyKey })
        .from(commercialActionIdempotency)
        .where(
          and(
            eq(commercialActionIdempotency.tenantId, tenantId),
            eq(commercialActionIdempotency.action, action)
          )
        );
    const agreementRows = (claimId: string) =>
      dbAdmin
        .select()
        .from(claimEscalationAgreements)
        .where(eq(claimEscalationAgreements.claimId, claimId));
    const staff = (userId: string) => ({
      authority: mintTestTenantAuthority(tenantId, { userId, role: 'staff', branchId }),
      session: { user: { id: userId, role: 'staff', tenantId, branchId } } as never,
    });
    const decide = (userId: string, idempotencyKey: string) =>
      saveRecoveryDecisionCore({
        ...staff(userId),
        claimId: claim.decision,
        decisionType: 'accepted',
        idempotencyKey,
      });
    const agree = (
      userId: string,
      idempotencyKey: string,
      claimId = claim.agreement,
      decisionReason = 'Member accepted the negotiation path.'
    ) =>
      saveClaimEscalationAgreementCore({
        ...staff(userId),
        claimId,
        decisionNextStatus: 'negotiation',
        decisionReason,
        feePercentage: 15,
        legalActionCapPercentage: 25,
        minimumFee: 25,
        paymentAuthorizationState: 'authorized',
        termsVersion: '2026-12-v1',
        idempotencyKey,
      });
    const refused = { success: false, error: 'Claim not found or access denied' };

    try {
      await dbAdmin
        .insert(tenants)
        .values({ id: tenantId, name: prefix, legalName: prefix, countryCode: 'XK' });
      await dbAdmin.insert(branches).values({ id: branchId, tenantId, name: prefix, slug: prefix });
      await dbAdmin.insert(user).values(
        userIds.map(id => ({
          id,
          tenantId,
          name: id,
          email: `${id}@example.test`,
          emailVerified: true,
          role: id === memberId ? 'member' : 'staff',
          branchId: id === memberId ? null : branchId,
          createdAt: new Date(),
          updatedAt: new Date(),
        }))
      );
      await dbAdmin.insert(claims).values(
        claimIds.map(id => ({
          id,
          tenantId,
          branchId,
          userId: memberId,
          staffId: id === claim.colleagues ? colleagueId : assigneeId,
          title: 'Case write replay fixture',
          category: 'vehicle',
          companyName: 'Fixture',
          caseLifecycleState: 'submitted' as const,
        }))
      );

      // A colleague's fresh key: refused with no statement written at all, not even a reservation
      // that is deleted again.
      const colleagueDecision = await writesDuring(() => decide(colleagueId, `${prefix}-d-col`));
      const colleagueAgreement = await writesDuring(() => agree(colleagueId, `${prefix}-a-col`));
      expect(colleagueDecision).toEqual({ result: refused, tables: [] });
      expect(colleagueAgreement).toEqual({ result: refused, tables: [] });
      expect(await keys('staff-claims.save-recovery-decision')).toEqual([]);
      expect(await keys('staff-claims.save-escalation-agreement')).toEqual([]);

      // The assignee completes each key once (the statement log sees the key and the case write);
      // a retry replays without a second write.
      const decided = await writesDuring(() => decide(assigneeId, `${prefix}-d-own`));
      const agreed = await writesDuring(() => agree(assigneeId, `${prefix}-a-own`));
      expect(decided.result.success).toBe(true);
      expect(agreed.result.success).toBe(true);
      expect(agreed.tables).toEqual(
        expect.arrayContaining([
          'insert:commercial_action_idempotency',
          'insert:claim_escalation_agreements',
          'update:commercial_action_idempotency',
        ])
      );
      const agreementAfterSave = await agreementRows(claim.agreement);
      expect(await decide(assigneeId, `${prefix}-d-own`)).toEqual(decided.result);
      expect(await agree(assigneeId, `${prefix}-a-own`)).toEqual(agreed.result);
      expect(await agreementRows(claim.agreement)).toEqual(agreementAfterSave);

      // Key collisions keep the helper's answers, and the losing claim is unchanged.
      expect(await agree(assigneeId, `${prefix}-a-own`, claim.ownOther)).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
      expect(await agree(colleagueId, `${prefix}-a-own`, claim.colleagues)).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_SCOPE_CONFLICT',
      });
      expect(await agreementRows(claim.ownOther)).toEqual([]);
      expect(await agreementRows(claim.colleagues)).toEqual([]);
      // A keyed retry with invalid terms answers as reuse, not as a validation error.
      expect(await agree(assigneeId, `${prefix}-a-own`, claim.agreement, '')).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
      expect(await agreementRows(claim.agreement)).toEqual(agreementAfterSave);

      // After reassignment the former assignee's completed key is refused, not replayed, and
      // nothing is written for it.
      await dbAdmin
        .update(claims)
        .set({ staffId: colleagueId })
        .where(inArray(claims.id, [claim.decision, claim.agreement]));
      expect(await writesDuring(() => decide(assigneeId, `${prefix}-d-own`))).toEqual({
        result: refused,
        tables: [],
      });
      expect(await writesDuring(() => agree(assigneeId, `${prefix}-a-own`))).toEqual({
        result: refused,
        tables: [],
      });
      expect(await keys('staff-claims.save-recovery-decision')).toHaveLength(1);
      expect(await keys('staff-claims.save-escalation-agreement')).toHaveLength(1);
      expect(await agreementRows(claim.agreement)).toEqual(agreementAfterSave);
    } finally {
      await dbAdmin
        .delete(commercialActionIdempotency)
        .where(eq(commercialActionIdempotency.tenantId, tenantId));
      await dbAdmin
        .delete(notificationDeliveries)
        .where(inArray(notificationDeliveries.claimId, claimIds));
      await dbAdmin.delete(notifications).where(inArray(notifications.userId, userIds));
      await dbAdmin.delete(domainEvents).where(inArray(domainEvents.entityId, claimIds));
      await dbAdmin.delete(auditLog).where(inArray(auditLog.entityId, claimIds));
      await dbAdmin
        .delete(claimEscalationAgreements)
        .where(inArray(claimEscalationAgreements.claimId, claimIds));
      await dbAdmin.delete(claims).where(inArray(claims.id, claimIds));
      await dbAdmin.delete(user).where(inArray(user.id, userIds));
      await dbAdmin.delete(branches).where(eq(branches.id, branchId));
      await dbAdmin.delete(tenants).where(eq(tenants.id, tenantId));
    }
  });
});
