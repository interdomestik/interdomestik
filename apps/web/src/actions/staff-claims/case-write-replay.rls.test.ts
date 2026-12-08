import { describe, expect, it, vi } from 'vitest';

// Explicit runner: pnpm db:rls:test:staff-detail (scripts/run-staff-detail-rls.mjs). Order #112.5:
// the recovery decision and escalation agreement web actions look up and record their idempotency
// key only inside the command's transaction, after its locked assignment check.
const enabled =
  process.env.S8_STAFF_DETAIL_DB_PROOF === '1' || process.env.REQUIRE_RLS_INTEGRATION === '1';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn() }));
vi.mock('@/lib/claim-notification-delivery-kick', () => ({
  kickClaimNotificationDeliveries: vi.fn(),
}));

describe.skipIf(!enabled)('staff case-write idempotency under the restricted role', () => {
  it('refuses a colleague and a former assignee without a reservation or a replay', async () => {
    const adminUrl = process.env.E2E_DATABASE_URL!;
    expect(new URL(adminUrl).hostname).toBe('127.0.0.1');
    expect(new URL(process.env.DATABASE_URL_RLS!).username).not.toBe(new URL(adminUrl).username);
    vi.stubEnv('DATABASE_URL', adminUrl);

    const db = await import('@interdomestik/database');
    const { and, branches, claimEscalationAgreements, claims, commercialActionIdempotency } = db;
    const { auditLog, dbAdmin, domainEvents, eq, inArray, notificationDeliveries } = db;
    const { notifications } = db;
    const { tenants, user } = db;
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
    const [decisionClaimId, agreementClaimId] = [`${prefix}-decision`, `${prefix}-agreement`];
    const claimIds = [decisionClaimId, agreementClaimId];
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
        .select({ acceptedById: claimEscalationAgreements.acceptedById })
        .from(claimEscalationAgreements)
        .where(eq(claimEscalationAgreements.claimId, claimId));
    const staff = (userId: string) => ({
      authority: mintTestTenantAuthority(tenantId, { userId, role: 'staff', branchId }),
      session: { user: { id: userId, role: 'staff', tenantId, branchId } } as never,
    });
    const decide = (userId: string, idempotencyKey: string) =>
      saveRecoveryDecisionCore({
        ...staff(userId),
        claimId: decisionClaimId,
        decisionType: 'accepted',
        idempotencyKey,
      });
    const agree = (userId: string, idempotencyKey: string) =>
      saveClaimEscalationAgreementCore({
        ...staff(userId),
        claimId: agreementClaimId,
        decisionNextStatus: 'negotiation',
        decisionReason: 'Member accepted the negotiation path.',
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
          staffId: assigneeId,
          title: 'Case write replay fixture',
          category: 'vehicle',
          companyName: 'Fixture',
          caseLifecycleState: 'submitted' as const,
        }))
      );

      // A colleague's fresh key: refused before any reservation, so nothing at all is written.
      expect(await decide(colleagueId, `${prefix}-d-colleague`)).toEqual(refused);
      expect(await agree(colleagueId, `${prefix}-a-colleague`)).toEqual(refused);
      expect(await keys('staff-claims.save-recovery-decision')).toEqual([]);
      expect(await keys('staff-claims.save-escalation-agreement')).toEqual([]);
      expect(await agreementRows(decisionClaimId)).toEqual([]);
      expect(await agreementRows(agreementClaimId)).toEqual([]);

      // The assignee completes each key once; a retry replays it without a second write.
      const decided = await decide(assigneeId, `${prefix}-d-own`);
      const agreed = await agree(assigneeId, `${prefix}-a-own`);
      expect(decided.success).toBe(true);
      expect(agreed.success).toBe(true);
      expect(await decide(assigneeId, `${prefix}-d-own`)).toEqual(decided);
      expect(await agree(assigneeId, `${prefix}-a-own`)).toEqual(agreed);
      expect(await keys('staff-claims.save-recovery-decision')).toEqual([
        { key: `${prefix}-d-own` },
      ]);
      expect(await keys('staff-claims.save-escalation-agreement')).toEqual([
        { key: `${prefix}-a-own` },
      ]);
      expect(await agreementRows(agreementClaimId)).toEqual([{ acceptedById: assigneeId }]);

      // After reassignment the former assignee's completed key is refused, not replayed.
      await dbAdmin
        .update(claims)
        .set({ staffId: colleagueId })
        .where(inArray(claims.id, claimIds));
      expect(await decide(assigneeId, `${prefix}-d-own`)).toEqual(refused);
      expect(await agree(assigneeId, `${prefix}-a-own`)).toEqual(refused);
      expect(await keys('staff-claims.save-recovery-decision')).toHaveLength(1);
      expect(await keys('staff-claims.save-escalation-agreement')).toHaveLength(1);
      expect(await agreementRows(agreementClaimId)).toEqual([{ acceptedById: assigneeId }]);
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
