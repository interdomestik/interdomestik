import { describe, expect, vi } from 'vitest';

import { paymentPortTestScheduledAuthority } from '../../../database/test/exchange-rates.fixture';
import { mailTransports, stubAcceptedMail } from './__tests__/renewal-mail.test-support';
import {
  DAY,
  jobDeps,
  openSwitch,
  seedMember,
  stageRow,
  tenantA,
  restoreStubsAfterEach,
  renewalDatabaseCase,
} from './__tests__/renewal-notices.test-support';
import { transportHook } from './__tests__/transport-hook';

vi.mock('@interdomestik/database/tenant-authority-context', async importOriginal =>
  (await import('../expiry-deliveries/__tests__/expiry.test-support')).spyOnTransactions(
    await importOriginal()
  )
);
vi.mock('@interdomestik/domain-communications/email', async () => {
  const { mockEmailTransport } = await import('./__tests__/transport-hook');
  return mockEmailTransport();
});

const attempts = vi.hoisted(() => ({ claim: vi.fn(), dispatch: vi.fn() }));
vi.mock(import('../expiry-deliveries'), async importOriginal => {
  const actual = await importOriginal();
  return {
    ...actual,
    createExpiryDeliveryWorker: (
      options: Parameters<typeof actual.createExpiryDeliveryWorker>[0]
    ) => {
      const worker = actual.createExpiryDeliveryWorker(options);
      return {
        claim: (...args: Parameters<typeof worker.claim>) => {
          attempts.claim();
          return worker.claim(...args);
        },
        dispatch: (...args: Parameters<typeof worker.dispatch>) => {
          attempts.dispatch();
          return worker.dispatch(...args);
        },
      };
    },
  };
});

restoreStubsAfterEach(() => {
  transportHook.beforeSend = null;
  vi.resetAllMocks();
  vi.restoreAllMocks();
});

describe.each(mailTransports)('renewal finish via %s', transport => {
  renewalDatabaseCase(
    'a provider acceptance whose finish is lost leaves the notice authorized, out of every later batch, with one handoff',
    async ({ fixture: { admin } }) => {
      const tenantId = `${tenantA}-accepted-${transport}`;
      const member = `accepted-${transport}`;
      const real = Date.now();
      await seedMember(admin, tenantId, member, new Date(real + 10 * DAY));
      await openSwitch(admin, tenantId);
      const { runMembershipRenewalNotices } = await import('./index');
      const provider = stubAcceptedMail(transport);
      const authority = paymentPortTestScheduledAuthority(tenantId);

      // The provider accepts, then the worker stalls past its lease: the finish is refused.
      provider.onCall(async () => {
        provider.onCall(null);
        await stageRow(
          admin,
          () =>
            admin`update membership_renewal_notices set lease_until = now() - interval '1 minute'
      where member_user_id = ${member}`
        );
      });
      const deps = { ...jobDeps(), transport };
      const first = await runMembershipRenewalNotices(authority, deps);
      expect(provider.sentTo()).toEqual([`${member}@example.test`]);
      // The worker stored no outcome, so the run reports a failed step, not a held notice.
      expect(first).toMatchObject({ sent: 0, held: 0, failed: 1 });
      expect(first.failures).toEqual([
        expect.objectContaining({ code: 'expiry_operational_failure' }),
      ]);
      const read = () => admin<{ state: string; authorized: boolean; code: string | null }[]>`
  select state, authorized_at is not null as authorized, last_error_code as code
  from membership_renewal_notices where member_user_id = ${member}`;
      const [row] = await read();
      expect(row).toEqual({ state: 'claimed', authorized: true, code: null });

      // Every later run excludes it: no second handoff, however often it runs.
      expect(attempts.claim).toHaveBeenCalledOnce();
      expect(attempts.dispatch).toHaveBeenCalledOnce();
      for (let run = 0; run < 2; run += 1) {
        expect(await runMembershipRenewalNotices(authority, deps)).toMatchObject({
          sent: 0,
          held: 0,
          failed: 0,
          queued: 0,
        });
      }
      expect(attempts.claim).toHaveBeenCalledOnce();
      expect(attempts.dispatch).toHaveBeenCalledOnce();
      expect(await read()).toEqual([row]);
      expect(provider).toHaveBeenCalledOnce();
    },
    120_000
  );

  for (const failure of [
    'lease expired before provider entry',
    'committed finish reply lost',
  ] as const) {
    renewalDatabaseCase(
      failure,
      async ({ fixture: { admin } }) => {
        const expired = failure === 'lease expired before provider entry';
        const member = `${expired ? 'expired' : 'committed'}-${transport}`;
        const tenantId = `${tenantA}-${member}`;
        const now = Date.now();
        await seedMember(admin, tenantId, member, new Date(now + 10 * DAY));
        await openSwitch(admin, tenantId);
        const transactions = await import('@interdomestik/database/tenant-authority-context');
        const { runMembershipRenewalNotices } = await import('./index');
        const provider = stubAcceptedMail(transport);
        const authority = paymentPortTestScheduledAuthority(tenantId);
        const deps = { ...jobDeps(() => now), transport };
        if (expired) {
          transportHook.beforeSend = async () => {
            await stageRow(
              admin,
              () => admin`update membership_renewal_notices set lease_until = now() - interval '1 minute'
              where member_user_id = ${member}`
            );
            const passed = performance.now() + 600_000;
            vi.spyOn(performance, 'now').mockReturnValue(passed);
          };
        } else {
          const transaction = vi.mocked(transactions.withTenantAuthority);
          const real = transaction.getMockImplementation()!;
          provider.onCall(() => {
            transaction.mockImplementationOnce(async (scope, action) => {
              await real(scope, action);
              throw new Error('synthetic lost finish reply');
            });
            return Promise.resolve();
          });
        }
        const first = await runMembershipRenewalNotices(authority, deps);
        expect(first).toMatchObject({ sent: 0, held: 0, failed: 1 });
        expect(first.failures).toEqual([
          expect.objectContaining({ code: 'expiry_operational_failure' }),
        ]);
        const read = () => admin<{ state: string; authorized: boolean; code: string | null }[]>`
        select state, authorized_at is not null as authorized, last_error_code as code
        from membership_renewal_notices where member_user_id = ${member}`;
        const [row] = await read();
        expect(row).toEqual({
          state: expired ? 'claimed' : 'sent',
          authorized: expired,
          code: null,
        });
        for (let run = 0; run < 2; run += 1) {
          expect(await runMembershipRenewalNotices(authority, deps)).toMatchObject({
            sent: 0,
            held: 0,
            failed: 0,
            queued: 0,
          });
        }
        expect(attempts.claim).toHaveBeenCalledOnce();
        expect(attempts.dispatch).toHaveBeenCalledOnce();
        expect(await read()).toEqual([row]);
        expect(provider).toHaveBeenCalledTimes(expired ? 0 : 1);
      },
      120_000
    );
  }
});
