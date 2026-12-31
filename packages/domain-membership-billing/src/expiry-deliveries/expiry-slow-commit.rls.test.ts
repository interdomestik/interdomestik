import { afterEach, describe, expect, vi } from 'vitest';

import { recipientScratchMissing } from '../../../database/test/wp11-verified-recipient-rls.fixture';
import {
  mailTransports,
  stubAcceptedMail,
} from '../renewal-notices/__tests__/renewal-mail.test-support';
import { billingDatabaseCases } from '../renewal-notices/__tests__/renewal-notices.test-support';
import { fixtureClock, withExpiryFixture, recipientId } from './__tests__/expiry.test-support';

const expiryCase = billingDatabaseCases<Parameters<Parameters<typeof withExpiryFixture>[1]>[0]>(
  run => withExpiryFixture(1, run),
  recipientScratchMissing
);

vi.mock(import('./delivery-queries'), () => import('./__tests__/expiry.test-support'));

vi.mock('@interdomestik/database/tenant-authority-context', async importOriginal =>
  (await import('./__tests__/expiry.test-support')).spyOnTransactions(await importOriginal())
);
vi.mock('@interdomestik/domain-communications/email', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@interdomestik/domain-communications/email')>();
  return { ...actual, sendEmailOutcome: vi.fn(actual.sendEmailOutcome) };
});

afterEach(() => {
  fixtureClock.now = () => Date.now();
  fixtureClock.authorizationSample = null;
  vi.resetAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe.each(mailTransports)('expiry handoff via %s', transport => {
  expiryCase(
    'a commit response delayed past the stored deadline makes no provider call and holds the authorized notice',
    async ({ fixture: { authority, enqueue, record } }) => {
      const periodId = `slow-${transport}`;
      const transactions = await import('@interdomestik/database/tenant-authority-context');
      const { createExpiryDeliveryWorker } = await import('./index');
      const provider = stubAcceptedMail(transport);
      const { sendEmailOutcome } = await import('@interdomestik/domain-communications/email');
      const render = vi.fn(() => ({ subject: 'Late', text: 'Late', html: '<p>Late</p>' }));
      const now = Date.now();
      let elapsed = 0;
      fixtureClock.now = () => now;
      const timeoutMs = 500;
      const worker = createExpiryDeliveryWorker({
        transport,
        timeoutMs,
        finishReserveMs: 1000,
        render,
        monotonic: () => elapsed,
      });

      await enqueue(periodId);
      const claim = await worker.claim(authority, periodId);
      if (!claim.ok) throw new Error(claim.code);
      // The response of the authorization commit arrives only after the whole budget passed.
      const transaction = vi.mocked(transactions.withTenantAuthority);
      const real = transaction.getMockImplementation()!;
      transaction.mockImplementationOnce(async (scope, action) => {
        const result = await real(scope, action);
        elapsed += timeoutMs;
        return result;
      });
      expect(await worker.dispatch(authority, claim.claim)).toEqual({
        ok: false,
        code: 'transport_deadline_elapsed',
        held: true,
      });
      expect(provider).not.toHaveBeenCalled();
      expect(render).not.toHaveBeenCalled();
      expect(sendEmailOutcome).not.toHaveBeenCalled();
      expect(await record(periodId)).toMatchObject({
        state: 'claimed',
        code: 'transport_deadline_elapsed',
        authorization: expect.objectContaining({ leaseToken: claim.claim.leaseToken }),
      });
    },
    120_000
  );

  const winter = { day: '2026-01-15', end: Date.parse('2026-01-15T23:00:00Z') };
  const summer = { day: '2026-07-15', end: Date.parse('2026-07-15T22:00:00Z') };
  const held = { ok: false, code: 'transport_deadline_elapsed', held: true };
  const message = { subject: 'Renewal', text: 'Renewal', html: '<p>Renewal</p>' };

  const boundaries = [
    {
      name: 'winter D−1 with wall ahead',
      period: winter,
      at: 'provider',
      delta: -1,
      wall: 300_000,
    },
    {
      name: 'summer D−1 with wall behind',
      period: summer,
      at: 'provider',
      delta: -1,
      wall: -300_000,
    },
    { name: 'D before the adapter', period: winter, at: 'render', delta: 0, wall: -300_000 },
    { name: 'D at adapter entry', period: summer, at: 'entry', delta: 0, wall: -300_000 },
    { name: 'D during provider setup', period: summer, at: 'provider', delta: 0, wall: -300_000 },
    { name: 'D+1 during provider setup', period: winter, at: 'provider', delta: 1, wall: -300_000 },
    {
      name: 'D+0.25 with a fractional sample',
      period: winter,
      at: 'provider',
      delta: 0.25,
      wall: -300_000,
    },
    {
      name: 'the earlier lease reserve at entry',
      period: winter,
      at: 'entry',
      delta: 0,
      wall: -300_000,
      reserveFirst: true,
    },
  ] as const;

  for (const [index, scenario] of boundaries.entries()) {
    expiryCase(
      scenario.name,
      async ({ fixture: { authority, enqueue, record } }) => {
        const periodId = `boundary-${transport}-${index}`;
        const email = await import('@interdomestik/domain-communications/email');
        const { createExpiryDeliveryWorker } = await import('./index');
        const provider = stubAcceptedMail(transport);
        const { period, at, delta, wall } = scenario;
        const reserveFirst = 'reserveFirst' in scenario;
        const deadline = period.end - (reserveFirst ? 100 : 0);
        const precise = delta === 0.25;
        const mark = deadline - (precise ? 100.5 : 100);
        let store = reserveFirst ? period.end - 599_100 : mark - 1000;
        fixtureClock.now = () => store;
        const started = 42;
        let monotonic = started;
        // At actual D+0.25, the later sample projects D+0.50. Flooring it would project D−0.25.
        const sample = precise ? deadline - 100.25 : mark;
        fixtureClock.authorizationSample = sample;
        const moveToBoundary = () => {
          monotonic = started + (deadline - mark) + delta;
        };
        const render = vi.fn(() => {
          monotonic = started + (deadline - sample) - 1;
          if (at === 'render') moveToBoundary();
          return message;
        });
        const worker = createExpiryDeliveryWorker({
          transport,
          timeoutMs: 500,
          finishReserveMs: 1000,
          render,
          monotonic: () => monotonic,
        });
        await enqueue(periodId, recipientId, period.day);
        const claim = await worker.claim(authority, periodId);
        if (!claim.ok) throw new Error(claim.code);
        store = mark;

        const adapter = vi.mocked(email.sendEmailOutcome);
        adapter.mockClear();
        const send = adapter.getMockImplementation()!;
        const setup = vi.fn();
        adapter.mockImplementationOnce(async (...args) => {
          if (at === 'entry') moveToBoundary();
          const wallClock = vi.spyOn(Date, 'now').mockReturnValue(deadline + wall);
          const prepare = () => {
            setup();
            if (at === 'provider') moveToBoundary();
            wallClock.mockReturnValue(deadline - wall);
          };
          const preparation = provider.prepareOnce(prepare);
          try {
            return await send(...args);
          } finally {
            wallClock.mockRestore();
            preparation.mockRestore();
          }
        });
        const result = await worker.dispatch(authority, claim.claim);
        const sent = delta < 0;
        expect(render).toHaveBeenCalledOnce();
        expect(adapter).toHaveBeenCalledTimes(at === 'render' ? 0 : 1);
        expect(setup).toHaveBeenCalledTimes(at === 'provider' ? 1 : 0);
        expect(provider).toHaveBeenCalledTimes(sent ? 1 : 0);
        expect(result).toEqual(sent ? { ok: true, state: 'sent' } : held);
        const row = await record(periodId);
        if (sent) {
          expect(row).toMatchObject({ state: 'sent', authorization: null, code: null });
        } else {
          expect(row).toMatchObject({
            state: 'claimed',
            code: 'transport_deadline_elapsed',
            authorization: { leaseToken: claim.claim.leaseToken, transportDeadline: deadline },
          });
        }
      },
      120_000
    );
  }

  for (const phase of ['lease expired before authorization', 'authorization reply lost'] as const) {
    expiryCase(
      phase,
      async ({ fixture: { authority, enqueue, record } }) => {
        const periodId = `${phase}-${transport}`;
        const transactions = await import('@interdomestik/database/tenant-authority-context');
        const { sendEmailOutcome } = await import('@interdomestik/domain-communications/email');
        const { createExpiryDeliveryWorker } = await import('./index');
        const provider = stubAcceptedMail(transport);
        const render = vi.fn(() => message);
        const worker = createExpiryDeliveryWorker({
          transport,
          timeoutMs: 500,
          finishReserveMs: 1000,
          render,
          monotonic: () => 42,
        });
        const adapter = vi.mocked(sendEmailOutcome);
        adapter.mockClear();
        let store = winter.end - 700_000;
        fixtureClock.now = () => store;
        await enqueue(periodId, recipientId, winter.day);
        const claim = await worker.claim(authority, periodId);
        if (!claim.ok) throw new Error(claim.code);
        const claimed = await record(periodId);
        const expired = phase === 'lease expired before authorization';
        const transaction = vi.mocked(transactions.withTenantAuthority);
        const real = transaction.getMockImplementation()!;
        transaction.mockImplementationOnce(async (scope, action) => {
          if (expired) store = claimed.lease!.expiresAt;
          const result = await real(scope, action);
          if (!expired) throw new Error('synthetic lost authorization reply');
          return result;
        });
        expect(await worker.dispatch(authority, claim.claim)).toEqual({
          ok: false,
          code: expired ? 'lease_lost' : 'expiry_operational_failure',
        });
        expect(render).not.toHaveBeenCalled();
        expect(adapter).not.toHaveBeenCalled();
        expect(provider).not.toHaveBeenCalled();
        const row = await record(periodId);
        if (expired) {
          expect(row).toEqual(claimed);
        } else {
          expect(row).toMatchObject({
            state: 'claimed',
            code: null,
            authorization: { leaseToken: claim.claim.leaseToken },
          });
        }
      },
      120_000
    );
  }
});
