import { expect, it, vi } from 'vitest';

import { fixtureClock, expiryRun } from './__tests__/expiry.test-support';

vi.mock(import('./delivery-queries'), () => import('./__tests__/expiry.test-support'));

vi.mock('@interdomestik/database/tenant-authority-context', async importOriginal =>
  (await import('./__tests__/expiry.test-support')).spyOnTransactions(await importOriginal())
);

it(
  'a commit response delayed past the stored deadline makes no provider call and holds the authorized notice',
  expiryRun(1, async ({ authority, enqueue, record }) => {
    const transactions = await import('@interdomestik/database/tenant-authority-context');
    const { createExpiryDeliveryWorker } = await import('./index');
    const provider = vi.fn(() => Promise.resolve(Response.json({ id: 'provider-ref' })));
    const render = vi.fn(() => ({ subject: 'Late', text: 'Late', html: '<p>Late</p>' }));
    vi.stubGlobal('fetch', provider);
    vi.stubEnv('RESEND_API_KEY', 'synthetic-test-key');
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
    vi.stubEnv('PLAYWRIGHT', '0');
    let now = Date.now();
    fixtureClock.now = () => now;
    const timeoutMs = 500;
    const worker = createExpiryDeliveryWorker({
      transport: 'resend',
      timeoutMs,
      finishReserveMs: 1000,
      render,
      monotonic: () => now,
    });

    try {
      await enqueue('slow');
      const claim = await worker.claim(authority, 'slow');
      if (!claim.ok) throw new Error(claim.code);
      // The response of the authorization commit arrives only after the whole budget passed.
      const transaction = vi.mocked(transactions.withTenantAuthority);
      const real = transaction.getMockImplementation()!;
      transaction.mockImplementationOnce(async (scope, action) => {
        const result = await real(scope, action);
        now += timeoutMs;
        return result;
      });
      expect(await worker.dispatch(authority, claim.claim)).toEqual({
        ok: false,
        code: 'transport_deadline_elapsed',
        held: true,
      });
      expect(provider).not.toHaveBeenCalled();
      expect(render).not.toHaveBeenCalled();
      expect(await record('slow')).toMatchObject({
        state: 'claimed',
        code: 'transport_deadline_elapsed',
        authorization: expect.objectContaining({ leaseToken: claim.claim.leaseToken }),
      });
    } finally {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  }),
  120_000
);
