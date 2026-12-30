import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  callbacks: [] as Array<() => Promise<void> | void>,
  emailOTP: vi.fn((config: unknown) => config),
  send: vi.fn(),
  normalize: vi.fn(() => 'sq'),
  deliver: vi.fn(),
}));

vi.mock('next/server', () => ({
  after: mocks.after,
}));
vi.mock('better-auth/plugins/email-otp', () => ({ emailOTP: mocks.emailOTP }));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: mocks.normalize,
  sendPasswordResetEmail: vi.fn(),
  sendSignInOtpEmail: mocks.send,
}));
vi.mock('@interdomestik/domain-communications/auth-delivery', () => ({
  deliverAuthMail: mocks.deliver,
  renderSignInOtpEmail: vi.fn(),
}));

import { buildAuthProviders } from './providers';
import { withSignInMailBinding } from './mail-delivery-binding';
import { SIGN_IN_CODE_TTL_MS, withOtpIssuanceStart } from './otp-issuance-clock';

type OtpPluginConfig = {
  allowedAttempts?: number;
  disableSignUp?: boolean;
  expiresIn?: number;
  resendStrategy?: string;
  storeOTP?: string;
  sendVerificationOTP: (
    input: { email: string; otp: string; type: string },
    context?: { request?: Request }
  ) => Promise<void>;
};

function plugin(): OtpPluginConfig {
  buildAuthProviders({ GITHUB_CLIENT_ID: '', GITHUB_CLIENT_SECRET: '' });
  return mocks.emailOTP.mock.calls.at(-1)?.[0] as OtpPluginConfig;
}

describe('IDA-UI03a0b2 deferred OTP provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('OTP_CONTENT_FREE_LOGGING', '1');
    mocks.callbacks.length = 0;
    mocks.after.mockImplementation((callback: () => Promise<void> | void) => {
      mocks.callbacks.push(AsyncLocalStorage.bind(callback));
    });
    mocks.send.mockResolvedValue({ success: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('C17 configures the frozen verifier and registers delivery without awaiting it', async () => {
    const config = plugin();
    await config.sendVerificationOTP({
      email: 'registered@example.com',
      otp: '123456',
      type: 'sign-in',
    });

    expect(config).toEqual(
      expect.objectContaining({
        storeOTP: 'hashed',
        expiresIn: 300,
        allowedAttempts: 3,
        resendStrategy: 'rotate',
        disableSignUp: true,
      })
    );
    expect(mocks.after).toHaveBeenCalledOnce();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('keeps the issuance clock duration equal to the configured OTP lifetime', () => {
    expect(plugin().expiresIn).toBe(SIGN_IN_CODE_TTL_MS / 1_000);
  });

  it('C18 schedules one delivery for each sign-in callback passed by Better Auth', async () => {
    const config = plugin();
    await config.sendVerificationOTP({
      email: 'registered@example.com',
      otp: '111111',
      type: 'sign-in',
    });
    await config.sendVerificationOTP({
      email: 'new@example.com',
      otp: '222222',
      type: 'sign-in',
    });

    expect(mocks.callbacks).toHaveLength(2);
    await mocks.callbacks[0]?.();
    await mocks.callbacks[1]?.();
    expect(mocks.send.mock.calls.map(call => call.length)).toEqual([3, 3]);
  });

  it('C19 contains deferred provider rejection and logs no OTP, email or raw error', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.send.mockResolvedValue({ success: false, error: 'RAW_PROVIDER_SECRET' });
    const config = plugin();
    await config.sendVerificationOTP({
      email: 'private@example.com',
      otp: '654321',
      type: 'sign-in',
    });

    await expect(mocks.callbacks[0]?.()).resolves.toBeUndefined();
    const serialized = JSON.stringify(error.mock.calls);
    expect(serialized).not.toContain('private@example.com');
    expect(serialized).not.toContain('654321');
    expect(serialized).not.toContain('RAW_PROVIDER_SECRET');
    error.mockRestore();
  });

  it('never sends or normalizes language if the platform drops the delivery task', async () => {
    mocks.after.mockImplementationOnce(() => {});
    await expect(
      plugin().sendVerificationOTP({
        email: 'registered@example.com',
        otp: '123456',
        type: 'sign-in',
      })
    ).resolves.toBeUndefined();
    expect(mocks.after).toHaveBeenCalledOnce();
    expect(mocks.callbacks).toHaveLength(0);
    expect(mocks.normalize).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it('does not register a delivery for an email-verification callback', async () => {
    await expect(
      plugin().sendVerificationOTP({
        email: 'registered@example.com',
        otp: '123456',
        type: 'email-verification',
      })
    ).resolves.toBeUndefined();
    expect(mocks.after).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });

  it.each(['member-1', null])(
    'forwards the admitted subject %s only from the deferred task',
    async subject => {
      const email = 'registered@example.com';
      const config = plugin();
      await withOtpIssuanceStart(Date.now(), () =>
        withSignInMailBinding({ tenantId: 'tenant_mk', subject, email }, async () => {
          await config.sendVerificationOTP({ email, otp: '123456', type: 'sign-in' });
          await config.sendVerificationOTP({ email, otp: '123456', type: 'sign-in' });
        })
      );
      expect(mocks.deliver).not.toHaveBeenCalled();
      await mocks.callbacks[1]?.();
      await mocks.callbacks[0]?.();
      const scope = {
        tenantId: 'tenant_mk',
        subject,
        kind: 'sign_in_code',
        id: expect.any(String),
      };
      expect(mocks.deliver).toHaveBeenNthCalledWith(1, expect.objectContaining({ email, scope }));
      expect(mocks.deliver.mock.calls[1]?.[0].scope).toEqual(
        mocks.deliver.mock.calls[0]?.[0].scope
      );
      expect(mocks.send).not.toHaveBeenCalled();
    }
  );

  it('keeps an earlier deadline received by the deferred callback', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(1_000);
    const email = 'registered@example.com';
    await withOtpIssuanceStart(2_000, () =>
      withSignInMailBinding({ tenantId: 'tenant_mk', subject: 'member-1', email }, () =>
        plugin().sendVerificationOTP({ email, otp: '123456', type: 'sign-in' })
      )
    );
    await mocks.callbacks[0]?.();
    expect(mocks.deliver).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ expiresAt: 301_000 })
    );
  });

  it('refuses a bound callback without an issuance start and logs one content-free incident', async () => {
    const email = 'registered@example.com';
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await withSignInMailBinding({ tenantId: 'tenant_mk', subject: 'member-1', email }, () =>
        plugin().sendVerificationOTP({ email, otp: '123456', type: 'sign-in' })
      );
      await mocks.callbacks[0]?.();
      expect(mocks.deliver).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledExactlyOnceWith('Auth mail delivery incident', {
        kind: 'sign_in_code',
        reason: 'issuance_start_missing',
      });
    } finally {
      log.mockRestore();
    }
  });

  it('does not reserve or send if the callback mailbox differs from the admission', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await withSignInMailBinding(
        { tenantId: 'tenant_mk', subject: 'member-1', email: 'registered@example.com' },
        () =>
          plugin().sendVerificationOTP({
            email: 'other@example.com',
            otp: '123456',
            type: 'sign-in',
          })
      );
      await mocks.callbacks[0]?.();
      expect(mocks.deliver).not.toHaveBeenCalled();
      expect(mocks.send).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledOnce();
    } finally {
      log.mockRestore();
    }
  });

  it('captures only the locale scalar before after, then normalizes it during delivery', async () => {
    const config = plugin();
    const request = new Request('https://ida.test/api/auth/email-otp', {
      headers: { 'x-interdomestik-locale': 'sq' },
    });
    const readHeader = vi.spyOn(request.headers, 'get');
    const completion = config.sendVerificationOTP(
      {
        email: 'synthetic@example.com',
        otp: '123456',
        type: 'sign-in',
      },
      { request }
    );
    expect(mocks.after).toHaveBeenCalledOnce();
    expect(readHeader).toHaveBeenCalledOnce();
    expect(mocks.normalize).not.toHaveBeenCalled();
    await completion;
    request.headers.set('x-interdomestik-locale', 'mk');
    readHeader.mockClear();
    await mocks.callbacks[0]?.();
    expect(readHeader).not.toHaveBeenCalled();
    expect(mocks.normalize).toHaveBeenCalledWith('sq');
    expect(mocks.send).toHaveBeenCalledWith('synthetic@example.com', '123456', 'sq');
    readHeader.mockRestore();
  });
});
