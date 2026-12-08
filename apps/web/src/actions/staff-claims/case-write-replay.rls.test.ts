import { getTableName, type Table } from 'drizzle-orm';
import { PgDatabase } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

// Explicit runner: pnpm db:rls:test:staff-detail (scripts/run-staff-detail-rls.mjs). Order #112.5:
// the recovery decision and escalation agreement actions refuse anyone but the assignee with a
// read-only pre-check before the commercial idempotency helper reserves or replays a key; the
// helper itself behaves exactly as before for the assignee.
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

// One-shot hook run right after the actions' assignment pre-check, before the idempotency helper.
const hooks = vi.hoisted(() => ({ afterPreCheck: null as null | (() => Promise<unknown>) }));
vi.mock('@interdomestik/domain-claims', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/domain-claims')>();
  return {
    ...actual,
    canStaffChangeCase: async (...args: Parameters<typeof actual.canStaffChangeCase>) => {
      const admitted = await actual.canStaffChangeCase(...args);
      const hook = hooks.afterPreCheck;
      hooks.afterPreCheck = null;
      if (hook) await hook();
      return admitted;
    },
  };
});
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
    const { notificationDeliveries, notifications, sql, tenants, user } = db;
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

      // A colleague's fresh key: refused by the read-only pre-check, so no statement at all is
      // written (not even a reservation that is deleted again).
      const colleagueDecision = await writesDuring(() => decide(colleagueId, `${prefix}-d-col`));
      const colleagueAgreement = await writesDuring(() => agree(colleagueId, `${prefix}-a-col`));
      expect(colleagueDecision).toEqual({ result: refused, tables: [] });
      expect(colleagueAgreement).toEqual({ result: refused, tables: [] });
      expect(await keys('staff-claims.save-recovery-decision')).toEqual([]);
      expect(await keys('staff-claims.save-escalation-agreement')).toEqual([]);

      // The assignee goes through the unchanged helper: reserve, write, complete; a retry replays.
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

      // The helper's own answers for the assignee, unchanged: reuse on other input, a key held by
      // another actor, and a reservation still in progress. The losing claims stay unchanged.
      expect(await agree(assigneeId, `${prefix}-a-own`, claim.ownOther)).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_KEY_REUSED',
      });
      expect(await agree(colleagueId, `${prefix}-a-own`, claim.colleagues)).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_SCOPE_CONFLICT',
      });
      const [completed] = await dbAdmin
        .select({ hash: commercialActionIdempotency.requestFingerprintHash })
        .from(commercialActionIdempotency)
        .where(eq(commercialActionIdempotency.idempotencyKey, `${prefix}-a-own`));
      await dbAdmin.insert(commercialActionIdempotency).values({
        id: `${prefix}-pending`,
        tenantId,
        actorUserId: assigneeId,
        action: 'staff-claims.save-escalation-agreement',
        idempotencyKey: `${prefix}-a-pending`,
        requestFingerprintHash: completed!.hash,
        responsePayload: {},
        status: 'pending',
      });
      expect(await agree(assigneeId, `${prefix}-a-pending`)).toMatchObject({
        success: false,
        code: 'IDEMPOTENCY_IN_PROGRESS',
      });
      expect(await agreementRows(claim.ownOther)).toEqual([]);
      expect(await agreementRows(claim.colleagues)).toEqual([]);
      expect(await agreementRows(claim.agreement)).toEqual(agreementAfterSave);

      // Identity: the reservation belongs to the bound principal. A session that does not match the
      // authority is refused before the helper, for a fresh and for a completed key.
      const mismatched = {
        authority: staff(assigneeId).authority,
        session: staff(colleagueId).session,
      };
      for (const idempotencyKey of [`${prefix}-a-fresh`, `${prefix}-a-own`]) {
        expect(
          await writesDuring(() =>
            saveClaimEscalationAgreementCore({
              ...mismatched,
              claimId: claim.agreement,
              decisionNextStatus: 'negotiation',
              decisionReason: 'Member accepted the negotiation path.',
              feePercentage: 15,
              legalActionCapPercentage: 25,
              minimumFee: 25,
              paymentAuthorizationState: 'authorized',
              termsVersion: '2026-12-v1',
              idempotencyKey,
            })
          )
        ).toEqual({ result: { success: false, error: 'Unauthorized' }, tables: [] });
      }
      // A blank claim ID is answered before the helper: no reservation.
      expect(await writesDuring(() => agree(assigneeId, `${prefix}-a-blank`, '  '))).toEqual({
        result: { success: false, error: 'Claim ID is required' },
        tables: [],
      });

      // A reassignment committed after the pre-check, before the helper replays the completed key:
      // the re-check refuses instead of answering the stored success. Accepted residual: only the
      // helper's INSERT ... ON CONFLICT DO NOTHING on the completed key runs; no row changes.
      const reassign = (staffId: string, claimId: string) =>
        dbAdmin.execute(sql`update claim set "staffId" = ${staffId} where id = ${claimId}`);
      const keyRows = () =>
        dbAdmin
          .select()
          .from(commercialActionIdempotency)
          .where(eq(commercialActionIdempotency.tenantId, tenantId));
      const keyRowsBefore = await keyRows();
      const inFlight = { result: refused, tables: ['insert:commercial_action_idempotency'] };
      hooks.afterPreCheck = () => reassign(colleagueId, claim.decision);
      expect(await writesDuring(() => decide(assigneeId, `${prefix}-d-own`))).toEqual(inFlight);
      hooks.afterPreCheck = () => reassign(colleagueId, claim.agreement);
      expect(await writesDuring(() => agree(assigneeId, `${prefix}-a-own`))).toEqual(inFlight);
      expect(await keyRows()).toEqual(keyRowsBefore);
      expect(hooks.afterPreCheck).toBeNull();

      // Once reassigned, the former assignee's completed key is refused by the pre-check itself.
      expect(await writesDuring(() => decide(assigneeId, `${prefix}-d-own`))).toEqual({
        result: refused,
        tables: [],
      });
      expect(await writesDuring(() => agree(assigneeId, `${prefix}-a-own`))).toEqual({
        result: refused,
        tables: [],
      });
      expect(await keys('staff-claims.save-recovery-decision')).toHaveLength(1);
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
