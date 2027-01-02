// @vitest-environment node

import { forEachInOrder } from '@/lib/in-order';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  mintPaymentPortTestIngress,
  paymentPortTestScheduledAuthority,
  runtimeRole,
} from '../../../../../packages/database/test/exchange-rates.fixture';
import {
  addCase,
  addMembership,
  addPricedPlan,
  addSaleOfMember,
  addSoldMember,
  addUser,
  auditRows,
  closeNewSales,
  KS,
  MK,
  openTriggerDatabase,
  setNewSales,
  type Admin,
} from './__tests__/seed.test-support';
import { answerAlert, sentry } from './__tests__/sentry.test-support';

vi.mock('@sentry/nextjs', async () => (await import('./__tests__/sentry.test-support')).sentry);

const DAY_MS = 86_400_000;
const crossings = 'pilot_trigger.case_access_across_tenants';
const findingOf = (entityId: string) => ({
  key: [entityId],
  entityType: 'claim',
  entityId,
  metadata: {},
});

async function raise(entityId: string) {
  const { raisePilotTrigger } = await import('./raise');
  const authority = paymentPortTestScheduledAuthority(MK);
  const finding = findingOf(entityId);
  return raisePilotTrigger(authority, 'case_access_across_tenants', [finding], { everyRun: false });
}

describe.skipIf(process.env.REQUIRE_RLS_INTEGRATION !== '1')(
  'the findings of the first review, under the runtime role',
  { timeout: 120_000 },
  () => {
    let admin: Admin;
    let close: () => Promise<void>;
    const rowsOf = async (entityId: string) =>
      (await auditRows(admin, crossings)).filter(row => row.entity_id === entityId);

    beforeAll(async () => {
      ({ admin, close } = await openTriggerDatabase(4));
      await forEachInOrder([MK, KS], async tenantId => {
        const branchId = `branch-${tenantId}`;
        await admin`insert into branches (id, tenant_id, name, slug)
          values (${branchId}, ${tenantId}, 'Synthetic', ${branchId})`;
        await addUser(admin, `admin-${tenantId}`, tenantId, 'tenant_admin');
        await addUser(admin, `agent-${tenantId}`, tenantId, 'agent');
        await addUser(admin, `verifier-${tenantId}`, tenantId, 'branch_manager');
      });
    }, 120_000);
    afterAll(() => close());
    beforeEach(() => {
      sentry.captureMessage.mockClear();
    });

    const scopeOf = (tenantId: string) => ({
      tenantId,
      agentId: `agent-${tenantId}`,
      branchId: `branch-${tenantId}`,
    });

    it('1: finds a verified payment that is not the amount of its sale', async () => {
      const { runEligibilityCheck } = await import('./index');
      const cash = { method: 'cash', recorder: `agent-${MK}`, verifier: `verifier-${MK}` } as const;
      const memberships = [
        { name: 'exact', payment: { ...cash, amount: 10_000 } },
        { name: 'underpaid', payment: { ...cash, amount: 5_000, sale: { price: 10_000 } } },
        { name: 'other-currency', payment: { ...cash, sale: { currency: 'USD' } } },
        { name: 'no-sale', payment: { ...cash, sale: null } },
      ];
      await forEachInOrder(memberships, item => addMembership(admin, scopeOf(MK), item));
      const report = await runEligibilityCheck(mintPaymentPortTestIngress('cron'));
      expect(report.activations.find(row => row.tenantId === MK)).toMatchObject({
        active: 4,
        unverified: 3,
      });
      const rows = await auditRows(admin, 'pilot_trigger.activation_without_payment');
      expect(new Map(rows.map(row => [row.entity_id, row.metadata.fault]))).toEqual(
        new Map([
          ['sub-no-sale', 'sale_amount_unknown'],
          ['sub-other-currency', 'payment_differs_from_sale'],
          ['sub-underpaid', 'payment_differs_from_sale'],
        ])
      );
    });

    it('2: finds what was sold in the first minute after the closing', async () => {
      const { runEligibilityCheck } = await import('./index');
      const closing = Math.floor(Date.now() / 1000) * 1000 - 2 * 3_600_000;
      const at = (seconds: number) => new Date(closing + seconds * 1000);
      await setNewSales(admin, KS, true, new Date());
      await closeNewSales(KS, `admin-${KS}`, 1);
      await admin`update audit_log set created_at = ${at(0).toISOString()}
        where action = 'pilot_switch.changed' and tenant_id = ${KS}`;
      const moments: [string, number][] = [
        ['before', -1],
        ['same-moment', 0],
        ['half-minute', 30],
        ['minute', 60],
      ];
      await forEachInOrder(moments, async ([name, seconds]) => {
        const payment = {
          method: 'card',
          transaction: name,
          sale: { soldAt: at(seconds) },
        } as const;
        await addMembership(admin, scopeOf(KS), { name, payment });
        await admin`update lead_payment_attempts set created_at = ${at(seconds).toISOString()}
          where id = ${'attempt-' + name}`;
      });
      const report = await runEligibilityCheck(mintPaymentPortTestIngress('cron'));
      const rows = await auditRows(admin, 'pilot_trigger.sale_while_closed');
      const found = rows.filter(row => row.tenant_id === KS).map(row => row.entity_id);
      expect(new Set(found)).toEqual(
        new Set(
          ['same-moment', 'half-minute', 'minute'].flatMap(name => [
            `sale-${name}`,
            `attempt-${name}`,
          ])
        )
      );
      expect(report.salesWhileClosed).toContainEqual({ tenantId: KS, found: 6 });
    });

    it('3: sends an alert again until its delivery is confirmed', async () => {
      // The process stops after the event was queued and before it was delivered.
      answerAlert.mockImplementationOnce(async () => {
        expect(await rowsOf('interrupted')).toEqual([]);
        throw new Error('synthetic stop');
      });
      await expect(raise('interrupted')).rejects.toThrow('synthetic stop');
      answerAlert.mockResolvedValueOnce(500);
      await expect(raise('interrupted')).rejects.toThrow('not confirmed');
      expect(await rowsOf('interrupted')).toEqual([]);

      expect(await raise('interrupted')).toBe(1);
      expect(sentry.captureMessage).toHaveBeenCalledTimes(3);
      expect(await raise('interrupted')).toBe(0);
      expect(sentry.captureMessage).toHaveBeenCalledTimes(3);
      expect(await rowsOf('interrupted')).toHaveLength(1);
    });

    it('3, kept: a stop between the alert and the row repeats the alert', async () => {
      answerAlert.mockImplementationOnce(async () => {
        await admin.unsafe(`revoke insert on audit_log from ${runtimeRole}`);
        return 200;
      });
      await expect(raise('no-row')).rejects.toMatchObject({ cause: { code: '42501' } });
      await admin.unsafe(`grant insert on audit_log to ${runtimeRole}`);
      expect(await raise('no-row')).toBe(1);
      expect(sentry.captureMessage).toHaveBeenCalledTimes(2);
    });

    it('4: stores and counts a finding once when two runs meet it', async () => {
      // Both connections are open before the race.
      await Promise.all([raise('warm-1'), raise('warm-2')]);
      sentry.captureMessage.mockClear();
      const counts = await Promise.all([raise('raced'), raise('raced')]);
      expect(counts.reduce((sum, count) => sum + count, 0)).toBe(1);
      expect(await rowsOf('raced')).toHaveLength(1);
      // At least once: the second run may repeat the alert, and the row ends the repeats.
      expect(sentry.captureMessage).toHaveBeenCalled();
      sentry.captureMessage.mockClear();
      expect(await raise('raced')).toBe(0);
      expect(sentry.captureMessage).not.toHaveBeenCalled();
    });

    it.each([
      [MK, 'MKD'],
      [KS, 'EUR'],
    ])('6: in %s compares linked cash in %s only with its own sale', async (tenantId, currency) => {
      const { runEligibilityCheck } = await import('./index');
      const scope = scopeOf(tenantId);
      const verifier = `verifier-${tenantId}`;
      const planId = `plan-own-${tenantId}`;
      const dearId = `plan-dear-${tenantId}`;
      await addPricedPlan(admin, tenantId, planId, 120);
      await addPricedPlan(admin, tenantId, dearId, 200);
      const sell = (name: string) =>
        addSoldMember(admin, scope, { name: `${name}-${tenantId}`, planId, verifier });
      const alone = await sell('alone');
      const beside = await sell('beside');
      const voided = await sell('voided');
      expect(alone.currency).toBe(currency);

      // Two more sales of a member, at the same and at another price, belong to other payments.
      const more = (name: string, memberId: string, plan: string) =>
        addSaleOfMember(admin, scope, { name: `${name}-${tenantId}`, memberId, planId: plan });
      await more('beside-same', beside.memberId, planId);
      await more('beside-dear', beside.memberId, dearId);
      // A living sale of the same price does not stand in for the voided one.
      await more('voided-same', voided.memberId, planId);
      await admin`update membership_sales set voided_at = now(), voided_by = ${scope.agentId},
        void_reason = 'Synthetic void' where tenant_id = ${tenantId} and id = ${voided.saleId}`;

      await runEligibilityCheck(mintPaymentPortTestIngress('cron'));
      const rows = await auditRows(admin, 'pilot_trigger.activation_without_payment');
      const sold = [alone, beside, voided].map(({ subscriptionId }) => subscriptionId);
      expect(
        rows
          .filter(row => sold.includes(row.entity_id))
          .map(row => [row.entity_id, row.metadata.fault])
      ).toEqual([[voided.subscriptionId, 'sale_amount_unknown']]);
    });

    it('5: counts a person once in the weekly review, whatever the role', async () => {
      const { runCaseAccessWeeklyReview } = await import('./index');
      const member = { memberId: `agent-${MK}`, tenantId: MK };
      await addCase(admin, { id: 'case-review', ...member });
      const openings = [
        { tenantId: MK, actorId: `agent-${MK}`, role: 'staff' },
        { tenantId: MK, actorId: `agent-${MK}`, role: 'admin' },
        { tenantId: KS, actorId: `agent-${KS}`, role: 'staff' },
        { tenantId: KS, actorId: `admin-${KS}`, role: 'staff' },
      ];
      await forEachInOrder(openings, async ({ tenantId, actorId, role }) => {
        await admin`insert into audit_log (id, tenant_id, actor_id, actor_role, action, entity_type, entity_id)
          values (${`opened-${actorId}-${role}`}, ${tenantId}, ${actorId}, ${role}, 'case.opened',
            'claim', 'case-review')`;
      });
      const nextWeek = new Date(Date.now() + 7 * DAY_MS);
      const review = await runCaseAccessWeeklyReview(mintPaymentPortTestIngress('cron'), nextWeek);
      const peopleOf = (tenantId: string) =>
        review.tenants.find(row => row.tenantId === tenantId)?.people;
      expect([peopleOf(MK), peopleOf(KS)]).toEqual([1, 2]);
      const stored = await auditRows(admin, 'case_access.weekly_review');
      expect(stored.find(row => row.tenant_id === MK)?.metadata.people).toEqual([
        {
          actorId: `agent-${MK}`,
          actorRole: 'admin,staff',
          openings: 2,
          cases: 1,
          casesNotAssigned: 1,
          refusals: 0,
          unknownRefusals: 0,
        },
      ]);
    });
  }
);
