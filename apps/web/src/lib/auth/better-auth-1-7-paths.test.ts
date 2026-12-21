import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTestInstance } from 'better-auth/test';

// Better Auth 1.7 upgrade: the exact paths our hooks and rate-limit rules name must still be the
// library's endpoints, and a credential signs in only where accountId equals the user id (R-27).
// The harness runs the real library on its memory adapter with our providers, hooks and config.

const mocks = vi.hoisted(() => ({
  verifyResetMailbox: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
  sendSignInOtpEmail: vi.fn(),
}));

vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./member-sign-in-fence-reader', () => ({
  memberSignInClosed: () => Promise.resolve(false),
  mailboxSignInClosed: () => Promise.resolve(false),
}));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: mocks.verifyResetMailbox,
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: mocks.sendPasswordResetEmail,
  sendSignInOtpEmail: mocks.sendSignInOtpEmail,
}));

import { authRequestAuthority } from './auth-request-authority';
import { authConfig } from './config';
import { databaseHooks } from './hooks';
import { buildAuthProviders } from './providers';
import { userSchemaConfig } from './schema';

const ORIGIN = 'http://ida.localhost:3000';
const PASSWORD = 'correct horse battery staple';
const customRules = authConfig.rateLimit.customRules;

type RateLimit = {
  enabled: boolean;
  window: number;
  max: number;
  customRules?: Record<string, false>;
};

async function harness(rateLimit: RateLimit = { enabled: false, window: 60, max: 100 }) {
  const providers = buildAuthProviders({ GITHUB_CLIENT_ID: 'id', GITHUB_CLIENT_SECRET: 'secret' });
  const instance = await getTestInstance(
    {
      baseURL: ORIGIN,
      rateLimit,
      hooks: { before: authRequestAuthority },
      databaseHooks,
      user: {
        ...userSchemaConfig,
        additionalFields: Object.fromEntries(
          Object.entries(userSchemaConfig.additionalFields).map(([key, field]) => [
            key,
            { ...field, required: false as const },
          ])
        ),
      },
      ...providers,
    },
    { disableTestUser: true }
  );
  const context = await instance.auth.$context;
  const createUser = async (email: string, accountId: (id: string) => string) => {
    const user = await context.adapter.create<{ id: string }>({
      model: 'user',
      data: { email, name: 'Member', emailVerified: true, role: 'member', tenantId: 'tenant_ks' },
      forceAllowId: false,
    });
    await context.internalAdapter.createAccount({
      userId: user.id,
      providerId: 'credential',
      accountId: accountId(user.id),
      password: await providers.emailAndPassword.password.hash(PASSWORD),
    });
    return user.id;
  };
  return { auth: instance.auth, context, createUser };
}

function post(path: string, body: object) {
  return new Request(`${ORIGIN}/api/auth${path}`, {
    method: 'POST',
    headers: {
      host: 'ida.localhost:3000',
      origin: ORIGIN,
      'content-type': 'application/json',
      'x-forwarded-for': '203.0.113.7',
    },
    body: JSON.stringify(body),
  });
}

async function errorCode(response: Response) {
  return ((await response.json()) as { code?: string }).code;
}

describe('Better Auth 1.7 endpoint paths', () => {
  beforeEach(() => vi.clearAllMocks());

  it('still serves every exact path our hooks, plugin and rate-limit rules name', async () => {
    const { auth } = await harness();
    const paths = new Set(
      Object.values(auth.api).map(endpoint => (endpoint as { path?: string }).path)
    );
    for (const path of [
      '/sign-in/email',
      '/sign-in/email-otp',
      '/email-otp/send-verification-otp',
      '/sign-in/social',
      '/callback/:id',
      '/sign-up/email',
      '/update-user',
      '/request-password-reset',
      '/reset-password',
    ]) {
      expect(paths, path).toContain(path);
    }
    for (const path of Object.keys(customRules)) expect(paths, path).toContain(path);
  });

  it('runs the onboarding authority hook on /sign-in/email-otp before the OTP check', async () => {
    const { auth } = await harness();
    const response = await auth.handler(
      post('/sign-in/email-otp', { email: 'nobody@example.test', otp: '123456' })
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('INVALID_ONBOARDING_CONTEXT');
  });

  it('runs the onboarding authority hook on /sign-in/social and refuses a forged selector', async () => {
    const { auth } = await harness();
    const response = await auth.handler(
      post('/sign-in/social', {
        provider: 'github',
        disableRedirect: true,
        additionalData: { onboarding: 'forged' },
      })
    );
    expect(response.status).toBe(400);
    expect(await errorCode(response)).toBe('INVALID_ONBOARDING_CONTEXT');
  });
});

describe('Better Auth 1.7 credential identity (R-27)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('signs in a credential keyed on the user id', async () => {
    const { auth, createUser } = await harness();
    await createUser('member@example.test', id => id);
    const response = await auth.handler(
      post('/sign-in/email', { email: 'member@example.test', password: PASSWORD })
    );
    expect(response.status).toBe(200);
  });

  it('refuses a legacy credential keyed on the e-mail', async () => {
    const { auth, createUser } = await harness();
    await createUser('legacy@example.test', () => 'legacy@example.test');
    const response = await auth.handler(
      post('/sign-in/email', { email: 'legacy@example.test', password: PASSWORD })
    );
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe('INVALID_EMAIL_OR_PASSWORD');
  });

  it('completes /reset-password through the mailbox hook and keeps one id-keyed credential', async () => {
    const { auth, context, createUser } = await harness();
    const userId = await createUser('reset@example.test', id => id);
    const requested = await auth.handler(
      post('/request-password-reset', { email: 'reset@example.test', redirectTo: '/reset' })
    );
    expect(requested.status).toBe(200);
    const url = String(mocks.sendPasswordResetEmail.mock.calls[0]?.[1]);
    const token = new URL(url).pathname.split('/').at(-1) ?? '';
    expect(token).not.toBe('');

    const reset = await auth.handler(
      post('/reset-password', { token, newPassword: 'a brand new passphrase' })
    );
    expect(reset.status).toBe(200);
    expect(mocks.verifyResetMailbox).toHaveBeenCalledWith(token);

    const accounts = await context.internalAdapter.findAccounts(userId);
    expect(accounts.map(account => [account.providerId, account.accountId])).toEqual([
      ['credential', userId],
    ]);
    const signIn = await auth.handler(
      post('/sign-in/email', { email: 'reset@example.test', password: 'a brand new passphrase' })
    );
    expect(signIn.status).toBe(200);
  });
});

describe('Better Auth 1.7 rate-limit custom rules', () => {
  beforeEach(() => vi.clearAllMocks());

  async function statuses(rateLimit: RateLimit, path: string, body: object, attempts = 6) {
    const { auth } = await harness(rateLimit);
    const result: number[] = [];
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      result.push((await auth.handler(post(path, body))).status);
    }
    return result;
  }

  const enabled = { enabled: true, window: 60, max: 100 };
  const wrongPassword = { email: 'nobody@example.test', password: 'wrong password' };
  const otpSend = { email: 'nobody@example.test', type: 'sign-in' };
  const otpSignIn = { email: 'nobody@example.test', otp: '123456' };

  it('the library throttles these paths by itself (control)', async () => {
    expect(await statuses(enabled, '/sign-in/email', wrongPassword)).toContain(429);
    expect(await statuses(enabled, '/email-otp/send-verification-otp', otpSend)).toContain(429);
    expect(await statuses(enabled, '/sign-in/email-otp', otpSignIn)).toContain(429);
  });

  it('our custom rules leave password and OTP sign-in and OTP send to the app limiter', async () => {
    const ours = { ...enabled, customRules };
    expect(await statuses(ours, '/sign-in/email', wrongPassword)).not.toContain(429);
    expect(await statuses(ours, '/email-otp/send-verification-otp', otpSend)).not.toContain(429);
    expect(await statuses(ours, '/sign-in/email-otp', otpSignIn)).not.toContain(429);
  });
});
