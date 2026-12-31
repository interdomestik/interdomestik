import { authProviders } from '@/lib/auth/providers';
import { releaseResetMailIfCurrent } from '@/lib/auth/different-email-recovery-store';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { sponsorMailDeps } from './_mail';
import * as onboarding from '@/app/api/webhooks/paddle/paddle-onboarding';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'synthetic-fixture-secret',
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));

const [request, generic] = vi.hoisted(() => [vi.fn(), vi.fn()]);
vi.mock('@/lib/auth', () => ({ auth: { api: { requestPasswordReset: request } } }));
vi.mock('@interdomestik/database/db', () => ({ dbAdmin: {} }));
vi.mock('@/lib/auth/different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: vi.fn(),
}));
vi.mock('@interdomestik/domain-communications/email', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/email')>()),
  sendPasswordResetEmail: generic,
  isEmailSuppressed: () => false,
}));
const origin = 'http://ida.localhost:3000';
const account = { id: 'member-1', tenantId: 'tenant_mk', email: 'member@example.test' };
const delivered = { ok: true, transport: 'smtp' } as const;
const deliver = vi.fn().mockResolvedValue(delivered);
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(settle => {
    resolve = settle;
  });
  return { promise, resolve };
}
const callback = (redirectTo: string, user = account, base = origin) =>
  authProviders.emailAndPassword.sendResetPassword({
    user,
    token: 'synthetic',
    url: base + '/api/auth/reset-password/synthetic?callbackURL=' + encodeURIComponent(redirectTo),
  });
const inviteInput = (ms = 2000) => ({
  account: { tenantId: account.tenantId, email: account.email, subject: account.id },
  locale: 'de' as const,
  sendBy: performance.now() + ms,
  deliver,
});
const adapter = sponsorMailDeps(account.tenantId, mintTestTenantAuthority(account.tenantId));
if (!adapter) throw new Error('Expected sponsor mail adapter');
const entry: typeof adapter.sendActivation = adapter.sendActivation;
const invite = (ms?: number) => entry(inviteInput(ms));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('BETTER_AUTH_URL', origin);
  vi.stubEnv('MK_HOST', '');
  vi.mocked(releaseResetMailIfCurrent).mockResolvedValue(true);
  deliver.mockResolvedValue(delivered);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  expect(generic).not.toHaveBeenCalled();
});

it('uses one localized callback outcome even with overlapping callbacks', async () => {
  const reachedFence = deferred<boolean>();
  vi.mocked(releaseResetMailIfCurrent).mockImplementation(() => {
    reachedFence.resolve(true);
    return reachedFence.promise;
  });
  request.mockImplementation(async ({ body }) => {
    const first = callback(body.redirectTo);
    await Promise.race([first, reachedFence.promise]);
    await Promise.all([first, callback(body.redirectTo)]);
  });
  await expect(invite()).resolves.toEqual(delivered);
  expect(deliver).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      to: account.email,
      html: expect.stringContaining('%2Fde%2Freset-password'),
    })
  );
});
it.each<[Partial<typeof account>, string, boolean?]>([
  [{ tenantId: 'tenant_ks' }, origin],
  [{ id: 'other-member' }, origin],
  [{ email: 'other@example.test' }, origin],
  [{}, 'invalid-origin'],
  [{}, 'https://foreign.example.test'],
  [{}, origin, false],
])('denies an inadmissible callback %j from %s', async (changes, base, current = true) => {
  vi.mocked(releaseResetMailIfCurrent).mockResolvedValue(current);
  request.mockImplementation(({ body }) =>
    callback(body.redirectTo, { ...account, ...changes }, base)
  );
  await expect(invite()).resolves.toBe('unsent');
  expect(deliver).not.toHaveBeenCalled();
});
it('closes on generic acknowledgement and ignores a callback still in that scope', async () => {
  const afterResponse = deferred<void>();
  let late: Promise<void> | undefined;
  request.mockImplementation(({ body }) => {
    late = afterResponse.promise.then(() => callback(body.redirectTo));
    return { status: true };
  });
  await expect(invite()).resolves.toBe('unsent');
  afterResponse.resolve();
  await late;
  expect(deliver).not.toHaveBeenCalled();
});

it('returns unsent when the reset request rejects before any callback', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  request.mockRejectedValueOnce(new Error('Synthetic reset request failure'));
  await expect(invite()).resolves.toBe('unsent');
  expect(request).toHaveBeenCalledOnce();
  expect(deliver).not.toHaveBeenCalled();
});

it('returns unsent for an unknown account despite a caller-supplied resolved result', async () => {
  const input = inviteInput();
  const email = 'unknown@example.test';
  const job = {
    ...input,
    account: { ...input.account, email },
    result: Promise.resolve(delivered),
  };
  request.mockResolvedValue({ status: true });

  await expect(entry(job)).resolves.toBe('unsent');
  expect(request).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ body: expect.objectContaining({ email }) })
  );
  expect(deliver).not.toHaveBeenCalled();
});
it('uses its own callback scope even when the job supplies extra scope and account fields', async () => {
  const input = inviteInput();
  const readExtra = vi.fn();
  const job = {
    ...input,
    account: {
      ...input.account,
      get extra() {
        readExtra();
        return true;
      },
    },
    get closed() {
      readExtra();
      return true;
    },
    get redirectTo() {
      readExtra();
      return 'https://foreign.example.test/reset';
    },
    get authOrigin() {
      readExtra();
      return 'https://foreign.example.test';
    },
  };
  request.mockImplementation(({ body }) => callback(body.redirectTo));

  await expect(entry(job)).resolves.toEqual(delivered);
  expect(deliver).toHaveBeenCalledOnce();
  expect(readExtra).not.toHaveBeenCalled();
});
it('denies a callback whose redirect differs from the preflight redirect', async () => {
  vi.spyOn(onboarding, 'buildTenantPasswordResetRedirectUrl').mockReturnValue(origin + '/');
  request.mockImplementation(({ body }) => callback(body.redirectTo));
  await expect(invite()).resolves.toBe('unsent');
  expect(deliver).not.toHaveBeenCalled();
});
it('expires at the original credential deadline even if the callback arrives later', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  await expect(Promise.all([invite(-1), invite(0)])).resolves.toEqual(['unsent', 'unsent']);
  expect(request).not.toHaveBeenCalled();
  const issuance = deferred<void>();
  request.mockImplementation(({ body }) => issuance.promise.then(() => callback(body.redirectTo)));
  const pending = invite(61 * 60_000);
  await vi.advanceTimersByTimeAsync(60 * 60_000);
  issuance.resolve();
  await expect(pending).resolves.toBe('unsent');
  await request.mock.results[0].value;
  expect(deliver).not.toHaveBeenCalled();
});
it.each([{}, { outcome: 'unsent' as const }])(
  'holds and revokes a pending handoff started 1 ms before expiry with extras %j',
  async extra => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    const entered = deferred<() => boolean>();
    const outcome = deferred<typeof delivered>();
    request.mockImplementation(({ body }) => callback(body.redirectTo));
    deliver.mockImplementation(({ canSend }) => {
      entered.resolve(canSend);
      return outcome.promise;
    });
    const job = { ...inviteInput(1), ...extra };
    const pending = entry(job);
    const canSend = await entered.promise;
    expect(request).toHaveBeenCalledOnce();
    expect(canSend()).toBe(true);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe('held');
    expect(canSend()).toBe(false);
    outcome.resolve(delivered);
  }
);
