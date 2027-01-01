import {
  leadPaymentAttempts,
  membershipCards,
  subscriptions,
  user,
} from '@interdomestik/database/schema';
import {
  addMembershipYear,
  skopjeDate,
} from '@interdomestik/domain-membership-billing/membership-calendar';
import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { insertLinkedCashAttempt } from '../../../../../packages/database/test/linked-cash-sale.fixture';
import {
  cleanupPilotSalesTenants,
  flipPilotSales,
  openPilotSalesContract,
  pilotSalesContractEnabled,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
  paymentAttemptState,
  registerCashDenialCases,
  seedLead,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';

vi.mock('@/lib/notifications', () => ({
  notifyPaymentVerificationUpdate: async () => ({ success: true }),
}));

describe.runIf(pilotSalesContractEnabled)('lead sales under a restricted PostgreSQL role', () => {
  let contract: Awaited<ReturnType<typeof openPilotSalesContract>> | undefined;
  beforeAll(async () => {
    contract = await openPilotSalesContract();
  });
  afterAll(async () => {
    await contract?.close();
  });

  registerCashDenialCases(() => contract!.dbAdmin);
  it('rolls back approval and its audit when the lead cannot move to paid', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-cash-conflict-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const { verifyCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      const target = await seedPaymentAttempt(dbAdmin, fixture, 'lost', {
        leadStatus: 'lost',
        linked: true,
      });
      const before = await paymentAttemptState(dbAdmin, tenantId, target);
      useSession(fixture, 'staff');

      expect(
        await verifyCashAttemptAction({
          attemptId: target.attemptId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        })
      ).toMatchObject({ success: false, code: 'CONFLICT' });
      expect(await paymentAttemptState(dbAdmin, tenantId, target)).toEqual(before);
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);

  it('refuses card attempts like missing attempts without changing approval or resubmission state', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-card-denied-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const { resubmitCashAttemptAction, verifyCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      const pending = await seedPaymentAttempt(dbAdmin, fixture, 'card-pending', {
        method: 'card',
      });
      const rejected = await seedPaymentAttempt(dbAdmin, fixture, 'card-rejected', {
        method: 'card',
        status: 'rejected',
      });
      const pendingBefore = await paymentAttemptState(dbAdmin, tenantId, pending);
      const rejectedBefore = await paymentAttemptState(dbAdmin, tenantId, rejected);
      const missingId = `${tenantId}-missing-attempt`;

      useSession(fixture, 'staff');
      const approve = (attemptId: string) =>
        verifyCashAttemptAction({
          attemptId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        });
      const approval = await approve(pending.attemptId);
      expect(approval).toMatchObject({ success: false });
      expect(approval).toEqual(await approve(missingId));

      useSession(fixture, 'agent');
      const resubmit = (attemptId: string) => resubmitCashAttemptAction({ attemptId });
      const resubmission = await resubmit(rejected.attemptId);
      expect(resubmission).toMatchObject({ success: false });
      expect(resubmission).toEqual(await resubmit(missingId));

      expect(await paymentAttemptState(dbAdmin, tenantId, pending)).toEqual(pendingBefore);
      expect(await paymentAttemptState(dbAdmin, tenantId, rejected)).toEqual(rejectedBefore);
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);

  it('retries approved cash after the flip and rejects unverified admission without effects', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-cash-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const { convertLeadToMember } = await import('@interdomestik/domain-leads');
      const { verifyCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      const paidId = await seedLead(dbAdmin, fixture, 'paid', 'paid');
      const otherId = await seedLead(dbAdmin, fixture, 'other', 'paid');
      const unlinkedLeadId = await seedLead(dbAdmin, fixture, 'unlinked', 'paid');
      const leadEmail = (id: string) => `${id}@example.test`;
      const admittedId = `${tenantId}-admitted`;
      const pendingId = `${tenantId}-pending`;
      const unlinkedId = `${tenantId}-unlinked`;
      // Seed the durable approval record left when fulfillment has not run yet.
      const { saleId } = await insertLinkedCashAttempt(dbAdmin.$client, {
        attemptId: admittedId,
        leadId: paidId,
        planId: fixture.planKey,
        status: 'succeeded',
        verifiedBy: fixture.staffId,
      });
      // An approval from before the sale link stays readable and gives no membership.
      await dbAdmin.insert(leadPaymentAttempts).values([
        {
          id: unlinkedId,
          tenantId,
          leadId: unlinkedLeadId,
          method: 'cash',
          status: 'succeeded',
          amount: 2000,
          verifiedBy: fixture.staffId,
          verifiedAt: new Date(),
        },
        {
          id: pendingId,
          tenantId,
          leadId: paidId,
          method: 'cash',
          status: 'pending',
          amount: 2000,
        },
      ]);
      await flipPilotSales(fixture.operatorAuthority, false, 1);

      await expect(
        convertLeadToMember(fixture.staffAuthority, {
          leadId: paidId,
          admission: { kind: 'check' },
        })
      ).rejects.toMatchObject({ code: 'CLOSED' });
      for (const [leadId, attemptId] of [
        [paidId, pendingId],
        [otherId, admittedId],
        [unlinkedLeadId, unlinkedId],
      ]) {
        await expect(
          convertLeadToMember(fixture.staffAuthority, {
            leadId,
            admission: { kind: 'verified_cash', attemptId },
          })
        ).rejects.toThrow('Lead payment is not verified');
      }
      expect(
        await dbAdmin
          .select()
          .from(user)
          .where(and(eq(user.tenantId, tenantId), eq(user.role, 'member')))
      ).toEqual([]);
      expect(
        await dbAdmin.select().from(subscriptions).where(eq(subscriptions.tenantId, tenantId))
      ).toEqual([]);
      expect(
        await dbAdmin.select().from(membershipCards).where(eq(membershipCards.tenantId, tenantId))
      ).toEqual([]);

      useSession(fixture, 'staff');
      const unlinked = { leadId: unlinkedLeadId, attemptId: unlinkedId };
      const unlinkedBefore = await paymentAttemptState(dbAdmin, tenantId, unlinked);
      expect(
        await verifyCashAttemptAction({
          attemptId: unlinkedId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        })
      ).toMatchObject({ success: false, code: 'CONFLICT' });
      expect(await paymentAttemptState(dbAdmin, tenantId, unlinked)).toEqual(unlinkedBefore);
      const result = await verifyCashAttemptAction({
        attemptId: admittedId,
        decision: 'approve',
        observedVersion: '2026-01-02 00:00:00.123456',
      });
      expect(result).toMatchObject({
        success: true,
        data: { status: 'succeeded', userId: expect.any(String) },
      });
      const fulfilled = await paymentAttemptState(dbAdmin, tenantId, {
        leadId: paidId,
        attemptId: admittedId,
      });
      const userId = fulfilled.lead.convertedUserId;
      expect(result).toMatchObject({ data: { userId } });
      expect(fulfilled.lead.status).toBe('converted');
      expect(fulfilled.audit).toEqual([]);
      expect(
        await dbAdmin
          .select({ id: user.id, email: user.email })
          .from(user)
          .where(and(eq(user.tenantId, tenantId), eq(user.role, 'member')))
      ).toEqual([{ id: userId, email: leadEmail(paidId) }]);
      expect(
        await dbAdmin
          .select({ id: subscriptions.id, userId: subscriptions.userId })
          .from(subscriptions)
          .where(eq(subscriptions.tenantId, tenantId))
      ).toEqual([{ id: `sub_sale_${saleId}`, userId }]);
      // The stored cash year stops at a Skopje midnight, and the approval names its last day.
      const [stored] = await dbAdmin
        .select({
          startsAt: subscriptions.currentPeriodStart,
          lastDay: sql<string>`((${subscriptions.currentPeriodEnd} at time zone 'UTC')
            at time zone 'Europe/Skopje' - interval '1 day')::date::text`,
          clock: sql<string>`((${subscriptions.currentPeriodEnd} at time zone 'UTC')
            at time zone 'Europe/Skopje')::time::text`,
        })
        .from(subscriptions)
        .where(eq(subscriptions.tenantId, tenantId));
      const lastDay = addMembershipYear(skopjeDate(stored.startsAt!));
      expect(stored).toMatchObject({ lastDay, clock: '00:00:00' });
      expect(result).toMatchObject({ data: { lastCoveredDay: lastDay } });
      expect(
        await dbAdmin
          .select({ userId: membershipCards.userId })
          .from(membershipCards)
          .where(eq(membershipCards.tenantId, tenantId))
      ).toEqual([{ userId }]);
      expect(
        await convertLeadToMember(fixture.staffAuthority, {
          leadId: paidId,
          admission: { kind: 'verified_cash', attemptId: admittedId },
        })
      ).toBeNull();
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);
});
