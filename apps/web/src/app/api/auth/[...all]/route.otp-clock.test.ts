import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildAuthProviders } from '@/lib/auth/providers';
import { POST } from './route';

type Callback = (input: { email: string; otp: string; type: 'sign-in' }) => Promise<void>;

const mocks = vi.hoisted(() => ({
  callbacks: [] as Array<() => Promise<void>>,
  deliver: vi.fn(),
  handler: vi.fn(),
  emailOTP: vi.fn((config: { sendVerificationOTP: Callback }) => config),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: {} } }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn() }));
vi.mock('@/lib/rate-limit-otp', () => ({ enforceOtpRateLimits: vi.fn() }));
vi.mock('@/lib/auth/tenant-lookup', () => ({
  lookupNeutralOtpAccountByEmail: vi.fn((email: string) =>
    Promise.resolve({ id: email, tenantId: 'tenant_ks', tenantClassificationPending: true })
  ),
}));
vi.mock('@/lib/audit.core', () => ({ extractRequestMetadata: vi.fn() }));
vi.mock('@interdomestik/database', () => ({ appendAnonymousTenantAuditEvent: vi.fn() }));
vi.mock('@/lib/tenant/public-intake-admission', () => ({ isPublicIntakeOpenForTenant: vi.fn() }));
vi.mock('better-auth/next-js', () => ({
  toNextJsHandler: () => ({ GET: vi.fn(), POST: mocks.handler }),
}));
vi.mock('better-auth/plugins/email-otp', () => ({ emailOTP: mocks.emailOTP }));
vi.mock('next/server', () => ({
  after: (callback: () => Promise<void>) => {
    mocks.callbacks.push(AsyncLocalStorage.bind(callback));
  },
}));
vi.mock('@interdomestik/domain-communications/auth-delivery', () => ({
  deliverAuthMail: mocks.deliver,
  renderSignInOtpEmail: vi.fn(),
}));

function sendRequest(email: string) {
  const host = 'ida.interdomestik.com';
  return new Request(`https://${host}/api/auth/email-otp/send-verification-otp`, {
    method: 'POST',
    headers: {
      host,
      origin: `https://${host}`,
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.8',
    },
    body: JSON.stringify({ email, type: 'sign-in' }),
  });
}

function latch() {
  let open!: () => void;
  const promise = new Promise<void>(resolve => {
    open = resolve;
  });
  return { open, promise };
}

function holdCallback(email: string) {
  const started = latch();
  const callback = latch();
  mocks.handler.mockImplementationOnce(async () => {
    started.open();
    await callback.promise;
    const config = mocks.emailOTP.mock.calls.at(-1)?.[0];
    if (!config) throw new Error('Missing OTP callback configuration');
    await config.sendVerificationOTP({ email, otp: '123456', type: 'sign-in' });
    return Response.json({ success: true });
  });
  return { started: started.promise, release: callback.open };
}

describe('sign-in code issuance clock on the neutral route', () => {
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('INTERDOMESTIK_PRODUCTION', '1');
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', 'tenant_ks');
    vi.stubEnv('OTP_RATE_LIMIT_HMAC_SECRET', 's'.repeat(32));
    vi.useFakeTimers();
    vi.setSystemTime(0);
    mocks.callbacks.length = 0;
    mocks.deliver.mockReset();
    mocks.handler.mockReset();
    buildAuthProviders({ GITHUB_CLIENT_ID: '', GITHUB_CLIENT_SECRET: '' });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([299_000, 300_000, 301_000])(
    'passes the issuance deadline when deferred until %i ms after a 62-second callback delay',
    async now => {
      const email = 'first@example.test';
      const issue = holdCallback(email);
      const response = POST(sendRequest(email));
      await issue.started;
      vi.setSystemTime(62_000);
      issue.release();
      expect(await (await response).json()).toEqual({ success: true });
      expect(mocks.deliver).not.toHaveBeenCalled();
      expect(mocks.callbacks).toHaveLength(1);
      vi.setSystemTime(now);
      await mocks.callbacks[0]?.();
      expect(mocks.deliver).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ email, expiresAt: 300_000 })
      );
    }
  );

  it('keeps concurrent request starts isolated when deferred tasks run in reverse order', async () => {
    const firstEmail = 'first@example.test';
    const secondEmail = 'second@example.test';
    const firstIssue = holdCallback(firstEmail);
    const first = POST(sendRequest(firstEmail));
    await firstIssue.started;
    vi.setSystemTime(20_000);
    const secondIssue = holdCallback(secondEmail);
    const second = POST(sendRequest(secondEmail));
    await secondIssue.started;
    vi.setSystemTime(62_000);
    firstIssue.release();
    expect((await first).status).toBe(200);
    vi.setSystemTime(82_000);
    secondIssue.release();
    expect((await second).status).toBe(200);
    expect(mocks.deliver).not.toHaveBeenCalled();
    expect(mocks.callbacks).toHaveLength(2);

    await mocks.callbacks[1]?.();
    await mocks.callbacks[0]?.();
    expect(mocks.deliver).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ email: secondEmail, expiresAt: 320_000 })
    );
    expect(mocks.deliver).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ email: firstEmail, expiresAt: 300_000 })
    );
  });
});
