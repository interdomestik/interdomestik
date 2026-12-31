import { overlap } from '../../../../../packages/database/test/pool-proof.fixture';
import { readPilotSwitch } from '@interdomestik/database/pilot-switch';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  cleanupPilotSalesTenants,
  finishSaleDuringPilotFlip,
  openPilotSalesContract,
  pilotSalesContractEnabled,
  seedPilotSalesTenant,
} from '../__tests__/pilot-sales.contract-test-support';
import {
  paymentAttemptState,
  request,
  seedPaymentAttempt,
  useSession,
} from './__tests__/pilot-lead-sales.test-support';
import { registerCashConcurrencyCases } from './pilot-lead-sales.cash-concurrency.contract-test-support';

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
