import {
  signal,
  waitForLockWaiters,
} from '../../../../../packages/database/test/exchange-rates-lock.fixture';
import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import { sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  finishSaleDuringPilotFlip,
  openPilotSalesContract,
  pilotSalesContractEnabled,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import { storedCash } from './__tests__/pilot-cash-state.test-support';
import {
  acceptedCash,
  paymentAttemptState,
  request,
  seedLead,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';
import { registerCashConcurrencyCases } from './pilot-lead-sales.cash-concurrency.contract-test-support';

type AdminDb = Awaited<ReturnType<typeof openPilotSalesContract>>['dbAdmin'];
type HoldLock = (hold: (pid: number) => Promise<void>) => Promise<unknown>;
type RunCash = () => Promise<unknown>;

async function contend(db: AdminDb, lock: HoldLock, first: RunCash, second?: RunCash) {
  const ready = signal();
  const release = signal();
  let blocker = 0;
  const holder = lock(async pid => {
    blocker = pid;
    ready.resolve();
    await release.promise;
  });
  const pending: Promise<unknown>[] = [];
  async function waitAtLock(run: RunCash) {
    const result = run();
    pending.push(result);
    await Promise.race([
      waitForLockWaiters(db.$client, blocker, pending.length),
      result.then(() => {
        throw new Error('Cash request finished before reaching the PostgreSQL lock');
      }),
    ]);
  }
  try {
    await Promise.race([ready.promise, holder]);
    await waitAtLock(first);
    if (second) await waitAtLock(second);
  } finally {
    release.resolve();
    await Promise.allSettled([holder, ...pending]);
  }
  await holder;
  return Promise.all(pending);
}

function holdAfterSale(
  db: AdminDb,
  table: 'lead_payment_attempts' | 'membership_payments'
): HoldLock {
  return hold =>
    db.transaction(async tx => {
      await tx.execute(sql`lock table public.${sql.identifier(table)} in access exclusive mode`);
      const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
      await hold(pid);
    });
}

async function cashLead(db: AdminDb, tenantId: string) {
  const fixture = await seedPilotSalesTenant(db, tenantId, true);
  const leadId = await seedLead(db, fixture, 'contended');
  const input = await acceptedCash(db, fixture, leadId);
  const { startPayment } = await import('@interdomestik/domain-leads');
  const start = (operationKey = input.operationKey) =>
    startPayment(
      { authority: fixture.agentAuthority, agentId: fixture.agentId, branchId: fixture.branchId },
      { ...input, operationKey }
    );
  const officeSale = ({
    leadId: buyer,
    collectionCurrency: _currency,
    ...offer
  }: typeof input) => ({ ...offer, buyer: { leadId: buyer } });
  return { fixture, leadId, start, sale: officeSale(input) };
}

async function sharedCashKey(dbAdmin: AdminDb, first: 'office' | 'agent') {
  const tenantId = `pilot-cash-shared-key-${randomUUID()}`;
  try {
    const { fixture, leadId, start, sale } = await cashLead(dbAdmin, tenantId);
    const { collectOfficeCash } =
      await import('../../../../../packages/domain-membership-billing/src/test/__tests__/individual-sales/office-cash-port.test-support');
    const office = () =>
      collectOfficeCash(fixture.staffAuthority, { sale, fiscalSeries: 'TEST', fiscalNumber: '1' });
    const officeFirst = first === 'office';
    const [winner, follower] = await contend(
      dbAdmin,
      holdAfterSale(dbAdmin, officeFirst ? 'membership_payments' : 'lead_payment_attempts'),
      officeFirst ? office : () => start(),
      officeFirst ? () => start() : office
    );
    const rows = await storedCash(dbAdmin, tenantId, leadId);
    const [officeResult, agent] = officeFirst ? [winner, follower] : [follower, winner];
    return { fixture, rows, office: officeResult, agent };
  } finally {
    await dbAdmin.execute(sql`delete from membership_payments where tenant_id = ${tenantId}`);
    await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
  }
}

overlap('pilot-cash', 2);

vi.mock('@/lib/notifications', () => ({
  notifyPaymentVerificationUpdate: () => Promise.resolve({ success: true }),
}));

describe.runIf(pilotSalesContractEnabled)('lead sales under a restricted PostgreSQL role', () => {
  let contract: Awaited<ReturnType<typeof openPilotSalesContract>> | undefined;
  beforeAll(async () => {
    contract = await openPilotSalesContract();
  });
  afterAll(async () => {
    await contract?.close();
  });

  registerCashConcurrencyCases(() => contract!.dbAdmin);

  it('creates one sale, attempt and audit for simultaneous cash starts with different keys', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-cash-two-agents-${randomUUID()}`;
    try {
      const { fixture, leadId, start } = await cashLead(dbAdmin, tenantId);
      // The first request holds its sale. The second must claim its own key before waiting at
      // the lead (fixed) or at the live-sale index while holding a share lock (old deadlock).
      const [first, second] = await contend(
        dbAdmin,
        holdAfterSale(dbAdmin, 'lead_payment_attempts'),
        () => start(),
        () => start(randomUUID())
      );
      const rows = await storedCash(dbAdmin, tenantId, leadId);
      expect(rows).toEqual([
        {
          sale_id: expect.any(String),
          sold_by: fixture.agentId,
          attempt_id: expect.any(String),
          attempt_sale_id: rows[0]?.sale_id,
          audit_id: `lead.cash_attempt_created:${rows[0]?.attempt_id}`,
        },
      ]);
      expect(first).toMatchObject({ ok: true, attemptId: rows[0].attempt_id });
      expect(second).toEqual({ ok: false, code: 'conflict' });
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);

  it('serializes agent and office cash with the same key (office first)', async () => {
    const { fixture, rows, office, agent } = await sharedCashKey(contract!.dbAdmin, 'office');
    expect(rows).toHaveLength(1);
    expect(rows[0].sold_by).toBe(fixture.staffId);
    expect(agent).toMatchObject({ ok: true, attemptId: rows[0].attempt_id });
    expect(office).toEqual(
      expect.objectContaining({
        ok: true,
        receipt: expect.objectContaining({ saleId: rows[0].sale_id }),
      })
    );
  }, 30_000);

  it('serializes agent and office cash with the same key (agent first)', async () => {
    const { fixture, rows, office, agent } = await sharedCashKey(contract!.dbAdmin, 'agent');
    expect(rows).toHaveLength(1);
    expect(rows[0].sold_by).toBe(fixture.agentId);
    expect(agent).toMatchObject({ ok: true, attemptId: rows[0].attempt_id });
    expect(office).toEqual({ ok: false, code: 'conflict' });
  }, 30_000);

  it('makes a cash start wait for a composed replay to release its lead', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-cash-held-replay-${randomUUID()}`;
    try {
      const { fixture, leadId, start, sale } = await cashLead(dbAdmin, tenantId);
      const { recordSaleInTx } =
        await import('@interdomestik/domain-membership-billing/payment-port-compose');
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const replay = (hold?: (pid: number) => Promise<void>) =>
        withTenantAuthority(fixture.staffAuthority, async tx => {
          const result = await recordSaleInTx(tx, fixture.staffAuthority, sale, {
            tenantId,
            id: fixture.staffId,
          });
          expect(result).toMatchObject({ ok: true });
          const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
          await hold?.(pid);
          return result;
        });
      await replay();
      const [started] = await contend(dbAdmin, replay, () => start());
      const rows = await storedCash(dbAdmin, tenantId, leadId);
      expect(rows).toHaveLength(1);
      expect(started).toMatchObject({ ok: true, attemptId: rows[0].attempt_id });
    } finally {
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);

  it('makes a flip wait for cash approval, then fulfills that approval after closure', async () => {
    const { dbAdmin } = contract!;
    const tenantId = `pilot-cash-flip-${randomUUID()}`;
    try {
      const fixture = await seedPilotSalesTenant(dbAdmin, tenantId, true);
      const { resubmitCashAttemptAction, verifyCashAttemptAction } =
        await import('@/features/admin/verification/actions/verification');
      const { withTenantAuthority } =
        await import('@interdomestik/database/tenant-authority-context');
      const admitted = await seedPaymentAttempt(dbAdmin, fixture, 'inflight', { linked: true });
      const later = await seedPaymentAttempt(dbAdmin, fixture, 'later', { linked: true });
      const rejected = await seedPaymentAttempt(dbAdmin, fixture, 'rejected', {
        status: 'rejected',
        linked: true,
      });
      const laterBefore = await paymentAttemptState(dbAdmin, tenantId, later);
      const rejectedBefore = await paymentAttemptState(dbAdmin, tenantId, rejected);
      const observed: { beforeConversion?: Awaited<ReturnType<typeof paymentAttemptState>> } = {};
      request.beforeConversion = async () => {
        await vi.waitFor(
          async () => {
            const state = await withTenantAuthority(fixture.staffAuthority, tx =>
              readPilotSwitch(tx, tenantId, 'new_sales')
            );
            expect(state).toMatchObject({ state: 'closed', revision: 2 });
          },
          { timeout: 5000 }
        );
        observed.beforeConversion = await paymentAttemptState(dbAdmin, tenantId, admitted);
      };

      useSession(fixture, 'staff');
      const approve = (attemptId: string) =>
        verifyCashAttemptAction({
          attemptId,
          decision: 'approve',
          observedVersion: '2026-01-02 00:00:00.123456',
        });
      const result = await finishSaleDuringPilotFlip({
        dbAdmin,
        operatorAuthority: fixture.operatorAuthority,
        expectedRevision: 1,
        intercept: hold => {
          request.hold = hold;
        },
        sell: () => approve(admitted.attemptId),
      });
      expect(observed.beforeConversion).toMatchObject({
        lead: { status: 'paid', convertedUserId: null },
        attempt: { status: 'succeeded', verifiedBy: fixture.staffId },
        audit: [{ action: 'VERIFY_PAYMENT_APPROVE', actorId: fixture.staffId }],
      });
      expect(result).toMatchObject({
        success: true,
        data: { status: 'succeeded', userId: expect.any(String) },
      });
      const fulfilled = await paymentAttemptState(dbAdmin, tenantId, admitted);
      expect(fulfilled.lead).toMatchObject({
        status: 'converted',
        convertedUserId: expect.any(String),
      });
      expect(result).toMatchObject({ data: { userId: fulfilled.lead.convertedUserId } });
      expect(fulfilled.attempt).toEqual(observed.beforeConversion?.attempt);
      expect(fulfilled.audit).toEqual(observed.beforeConversion?.audit);

      expect(await approve(later.attemptId)).toMatchObject({ success: false, code: 'CLOSED' });
      expect(await paymentAttemptState(dbAdmin, tenantId, later)).toEqual(laterBefore);
      useSession(fixture, 'agent');
      expect(await resubmitCashAttemptAction({ attemptId: rejected.attemptId })).toMatchObject({
        success: false,
        code: 'CLOSED',
      });
      expect(await paymentAttemptState(dbAdmin, tenantId, rejected)).toEqual(rejectedBefore);
    } finally {
      request.beforeConversion = undefined;
      await cleanupPilotSalesTenants(dbAdmin, [tenantId]);
    }
  }, 30_000);
});
