import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  emailOTP: vi.fn((config: unknown) => config),
  normalizeSignInOtpLocale: vi.fn((value: string | null | undefined) =>
    ['sq', 'en', 'sr', 'mk', 'de'].includes(value ?? '') ? value : 'en'
  ),
  sendPasswordResetEmail: vi.fn(),
  sendSignInOtpEmail: vi.fn(),
  callbacks: [] as Array<() => Promise<void> | void>,
}));

vi.mock('next/server', () => ({
  after: (callback: () => Promise<void> | void) => mocks.callbacks.push(callback),
}));

vi.mock('better-auth/plugins/email-otp', () => ({
  emailOTP: mocks.emailOTP,
}));

vi.mock('../email', () => ({
  normalizeSignInOtpLocale: mocks.normalizeSignInOtpLocale,
  sendPasswordResetEmail: mocks.sendPasswordResetEmail,
  sendSignInOtpEmail: mocks.sendSignInOtpEmail,
}));

// The mailbox-currency check is covered by providers.reset-mail.test.ts.
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: async () => true,
}));

import { authProviders, buildAuthProviders } from './providers';

describe('authProviders email OTP plugin', () => {
  const otpPlugin = mocks.emailOTP.mock.calls[0]?.[0] as {
    sendVerificationOTP: (
      args: { email: string; otp: string; type: string },
      context?: { request?: Request }
    ) => Promise<void>;
  };

  it('registers the email OTP plugin', () => {
    expect(authProviders.plugins).toHaveLength(3);
    // The member sign-in fence replaces the adapter first, before any other plugin reads it.
    expect(authProviders.plugins[0]?.id).toBe('member-sign-in-fence');
    expect(mocks.emailOTP).toHaveBeenCalledTimes(1);
    expect(otpPlugin).toBeDefined();
  });

  it('omits the GitHub social provider when OAuth credentials are absent', () => {
    const providers = buildAuthProviders({
      GITHUB_CLIENT_ID: '',
      GITHUB_CLIENT_SECRET: '',
    });

    expect(providers).not.toHaveProperty('socialProviders.github');
  });

  it.each([undefined, '', 'closed', 'Open', 'open ', 'open'])(
    'only opens password and email code sign-up for the exact value open (%s)',
    value => {
      const providers = buildAuthProviders({ IDENTITY_PUBLIC_SIGN_UP: value });
      const disableSignUp = value !== 'open';
      expect(providers.emailAndPassword.disableSignUp).toBe(disableSignUp);
      expect(mocks.emailOTP).toHaveBeenLastCalledWith(expect.objectContaining({ disableSignUp }));
    }
  );

  beforeEach(() => {
    mocks.sendPasswordResetEmail.mockReset();
    mocks.sendSignInOtpEmail.mockReset();
    mocks.sendSignInOtpEmail.mockResolvedValue({ success: true });
    mocks.callbacks.length = 0;
  });

  it('contains sign-in OTP email delivery failure after scheduling', async () => {
    mocks.sendSignInOtpEmail.mockResolvedValue({
      success: false,
      error: 'Email provider unavailable',
    });

    await expect(
      otpPlugin.sendVerificationOTP({
        email: 'member@example.com',
        otp: '123456',
        type: 'sign-in',
      })
    ).resolves.toBeUndefined();
    await expect(mocks.callbacks[0]?.()).resolves.toBeUndefined();
  });

  it('ignores non sign-in OTP types', async () => {
    await expect(
      otpPlugin.sendVerificationOTP({
        email: 'member@example.com',
        otp: '123456',
        type: 'email-verification',
      })
    ).resolves.toBeUndefined();

    expect(mocks.sendSignInOtpEmail).not.toHaveBeenCalled();
  });

  it.each([
    ['sq', 'sq'],
    ['en', 'en'],
    ['sr', 'sr'],
    ['mk', 'mk'],
    ['de', 'de'],
    ['hr', 'en'],
  ])('allowlists the %s OTP wording locale as %s', async (header, expected) => {
    await otpPlugin.sendVerificationOTP(
      { email: 'member@example.com', otp: '123456', type: 'sign-in' },
      {
        request: new Request('https://ida.test/api/auth/email-otp', {
          headers: { 'x-interdomestik-locale': header },
        }),
      }
    );
    await mocks.callbacks[0]?.();

    expect(mocks.sendSignInOtpEmail).toHaveBeenCalledWith('member@example.com', '123456', expected);
  });

  it('registers the configured GitHub provider unchanged', () => {
    const providers = buildAuthProviders({
      GITHUB_CLIENT_ID: 'synthetic-client',
      GITHUB_CLIENT_SECRET: 'synthetic-secret',
    });
    expect(providers.socialProviders?.github).toMatchObject({
      clientId: 'synthetic-client',
      clientSecret: 'synthetic-secret',
    });
  });

  it('preserves reset sender rejection instead of reporting success', async () => {
    const failure = new Error('SYNTHETIC_RESET_FAILURE');
    mocks.sendPasswordResetEmail.mockRejectedValueOnce(failure);
    await expect(
      authProviders.emailAndPassword.sendResetPassword({
        user: { email: 'synthetic@example.com' },
        url: 'https://ida.test/reset/synthetic',
        token: 'synthetic',
      })
    ).rejects.toBe(failure);
    expect(mocks.sendPasswordResetEmail).toHaveBeenCalledWith(
      'synthetic@example.com',
      'https://ida.test/reset/synthetic',
      { account: null, event: 'synthetic' }
    );
  });

  it.each([undefined, null])('preserves the %s locale-header fallback', async header => {
    await otpPlugin.sendVerificationOTP(
      { email: 'member@example.com', otp: '123456', type: 'sign-in' },
      header === undefined
        ? undefined
        : { request: new Request('https://ida.test/api/auth/email-otp') }
    );
    await mocks.callbacks[0]?.();
    expect(mocks.normalizeSignInOtpLocale).toHaveBeenLastCalledWith(header);
    expect(mocks.sendSignInOtpEmail).toHaveBeenCalledWith('member@example.com', '123456', 'en');
  });
});
