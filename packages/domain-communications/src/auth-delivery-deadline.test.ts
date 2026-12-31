import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deliverAuthMail } from './auth-delivery';
import { sendEmailOutcome, type EmailTransport } from './email-transport';
import { provesNotAccepted } from './delivery-codes';

const mock = vi.hoisted(() => {
  const sendMail = vi.fn();
  return {
    authorize: vi.fn(),
    commit: vi.fn(),
    finish: vi.fn(),
    sendMail,
    createTransport: vi.fn(() => ({ sendMail })),
    fetch: vi.fn(),
  };
});

vi.mock('@interdomestik/database/tenant-authority-registrar', () => ({
  mintAuthDeliveryAuthority: () => ({ expiresAtMs: Date.now() + 300_000 }),
  runAuthDeliveryTransaction: async (
    _authority: unknown,
    scope: unknown,
    work: (tx: unknown, binding: unknown) => unknown
  ) => {
    const result = await work({}, scope);
    mock.commit(result);
    return result;
  },
}));
vi.mock('./notification-deliveries/outcomes', () => ({
  reserveDeliveryOutcome: vi.fn((_tx: unknown, reservation: unknown) => ({
    inserted: true,
    reservation,
  })),
  authorizeDeliveryOutcome: mock.authorize,
  updateDeliveryOutcome: mock.finish,
}));
vi.mock('./recipient-locale', () => ({ resolveRecipientLocale: () => 'sq' }));
vi.mock('nodemailer', () => ({ createTransport: mock.createTransport }));

const recipient = 'member@example.test';
const deadlineMs = 300_000;
const rendered = { subject: 'Sign-in code', html: '<p>Code</p>', text: 'Code' };
const options = { idempotencyKey: 'code-outcome', timeoutMs: 20_000, deadlineMs };
const mail = {
  scope: {
    tenantId: 'tenant_ks',
    subject: 'member-1',
    kind: 'sign_in_code',
    id: options.idempotencyKey,
  },
  email: recipient,
  expiresAt: deadlineMs,
  render: () => rendered,
} as const;
const expired = { state: 'skipped', causeCode: 'expired' };
const lease = {
  id: mail.scope.id,
  leaseToken: 'lease',
  authorizedAt: new Date(299_000).toISOString(),
};
const transports = ['smtp', 'resend'] as const;

function configure(transport: EmailTransport) {
  vi.stubEnv('SMTP_HOST', transport === 'smtp' ? 'localhost' : '');
  return transport === 'smtp' ? mock.sendMail : mock.fetch;
}

function moveClockDuringAdapterPreparation(transport: EmailTransport, now: number) {
  if (transport === 'smtp') {
    mock.createTransport.mockImplementationOnce(() => {
      vi.setSystemTime(now);
      return { sendMail: mock.sendMail };
    });
    return;
  }
  const stringify = JSON.stringify;
  vi.spyOn(JSON, 'stringify').mockImplementationOnce((value: unknown) => {
    vi.setSystemTime(now);
    return stringify(value);
  });
}

describe.each(transports)('auth delivery deadline via %s', transport => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
    vi.stubEnv('PLAYWRIGHT', '0');
    vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', 'production');
    vi.stubEnv('RESEND_API_KEY', 'mock-key');
    vi.stubGlobal('fetch', mock.fetch);
    vi.resetAllMocks();
    mock.authorize.mockReturnValue(lease);
    mock.finish.mockImplementation((_tx, _id, outcome: unknown) => outcome);
    mock.sendMail.mockResolvedValue({ accepted: [recipient], rejected: [] });
    mock.fetch.mockImplementation(() => Promise.resolve(Response.json({ id: 'receipt' })));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it.each([299_000, 300_000, 301_000])('evaluates issuance expiry at %i ms', async now => {
    const provider = configure(transport);
    vi.setSystemTime(now);
    const beforeDeadline = now < deadlineMs;
    await expect(deliverAuthMail(mail)).resolves.toBe(beforeDeadline ? 'sent' : 'failed');
    if (beforeDeadline) {
      expect(mock.authorize).toHaveBeenCalledWith(
        {},
        expect.anything(),
        new Date(deadlineMs).toISOString()
      );
      expect(provider).toHaveBeenCalledOnce();
      expect(mock.finish).toHaveBeenCalledExactlyOnceWith(
        {},
        mail.scope.id,
        { state: 'sent', causeCode: null },
        'lease'
      );
    } else {
      expect(mock.authorize).not.toHaveBeenCalled();
      expect(provider).not.toHaveBeenCalled();
      expect(mock.finish).toHaveBeenCalledExactlyOnceWith({}, mail.scope.id, expired, undefined);
    }
  });

  it('closes the lease as expired when dispatch authorization commits across expiry', async () => {
    const provider = configure(transport);
    vi.setSystemTime(299_900);
    mock.commit.mockImplementation((result: unknown) => {
      if (result === lease) vi.setSystemTime(300_100);
    });
    await expect(deliverAuthMail(mail)).resolves.toBe('failed');
    expect(mock.authorize).toHaveBeenCalledWith(
      {},
      expect.anything(),
      new Date(deadlineMs).toISOString()
    );
    expect(provider).not.toHaveBeenCalled();
    expect(mock.finish).toHaveBeenCalledExactlyOnceWith({}, mail.scope.id, expired, 'lease');
  });

  it.each([300_000, 300_001])(
    'proves non-acceptance when adapter preparation reaches %i ms',
    async now => {
      const provider = configure(transport);
      vi.setSystemTime(299_999);
      moveClockDuringAdapterPreparation(transport, now);
      const result = await sendEmailOutcome(transport, recipient, rendered, options);
      expect(Date.now()).toBe(now);
      expect(result).toEqual({
        ok: false,
        retryable: false,
        code: 'transport_deadline_elapsed',
        detail: 'transport_deadline_elapsed',
      });
      expect(!result.ok && provesNotAccepted(result.code)).toBe(true);
      expect(provider).not.toHaveBeenCalled();
    }
  );

  it('records adapter expiry as skipped on the authorized sign-in lease', async () => {
    const provider = configure(transport);
    vi.setSystemTime(299_999);
    moveClockDuringAdapterPreparation(transport, deadlineMs);
    await expect(deliverAuthMail(mail)).resolves.toBe('failed');
    expect(Date.now()).toBe(deadlineMs);
    expect(provider).not.toHaveBeenCalled();
    expect(mock.finish).toHaveBeenCalledExactlyOnceWith({}, mail.scope.id, expired, 'lease');
  });

  it('preserves a provider response when called without a deadline', async () => {
    const provider = configure(transport);
    vi.setSystemTime(deadlineMs);
    await expect(
      sendEmailOutcome(transport, recipient, rendered, {
        idempotencyKey: options.idempotencyKey,
        timeoutMs: options.timeoutMs,
      })
    ).resolves.toEqual({ ok: true, transport });
    expect(provider).toHaveBeenCalledOnce();
  });

  it.each([-300_000, 300_000])(
    'enters at projected D−1 with wall clock offset %i ms, even if preparation steps it',
    async offset => {
      const provider = configure(transport);
      vi.setSystemTime(deadlineMs + offset);
      moveClockDuringAdapterPreparation(transport, deadlineMs - offset);
      await expect(
        sendEmailOutcome(transport, recipient, rendered, {
          ...options,
          deadlineNow: () => deadlineMs - 1,
        })
      ).resolves.toEqual({ ok: true, transport });
      expect(Date.now()).toBe(deadlineMs - offset);
      expect(provider).toHaveBeenCalledOnce();
    }
  );

  it('refuses at projected D before provider setup or request serialization', async () => {
    const provider = configure(transport);
    vi.setSystemTime(deadlineMs - 300_000);
    const stringify = vi.spyOn(JSON, 'stringify');
    const result = await sendEmailOutcome(transport, recipient, rendered, {
      ...options,
      deadlineNow: () => deadlineMs,
    });
    expect(mock.createTransport).not.toHaveBeenCalled();
    expect(stringify).not.toHaveBeenCalled();
    expect(provider).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      retryable: false,
      code: 'transport_deadline_elapsed',
    });
  });

  it.each([0, 0.25])('refuses when projected time reaches D+%s during setup', async over => {
    const provider = configure(transport);
    vi.setSystemTime(deadlineMs - 300_000);
    let now = deadlineMs - 1;
    const prepare = () => {
      now = deadlineMs + over;
      vi.setSystemTime(deadlineMs - 600_000);
    };
    if (transport === 'smtp') {
      mock.createTransport.mockImplementationOnce(() => {
        prepare();
        return { sendMail: mock.sendMail };
      });
    } else {
      const stringify = JSON.stringify;
      vi.spyOn(JSON, 'stringify').mockImplementationOnce((value: unknown) => {
        prepare();
        return stringify(value);
      });
    }
    const result = await sendEmailOutcome(transport, recipient, rendered, {
      ...options,
      deadlineNow: () => now,
    });
    expect(now).toBe(deadlineMs + over);
    expect(provider).not.toHaveBeenCalled();
    expect(!result.ok && provesNotAccepted(result.code)).toBe(true);
  });

  it('limits a pending handoff to the projected time left and returns ambiguous timeout', async () => {
    const provider = configure(transport);
    vi.setSystemTime(deadlineMs - 300_000);
    const pending = new Promise<never>(() => {});
    mock.fetch.mockReturnValue(pending);
    mock.sendMail.mockReturnValue(pending);
    const abort = vi.spyOn(AbortController.prototype, 'abort');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const result = sendEmailOutcome(transport, recipient, rendered, {
      ...options,
      deadlineNow: () => deadlineMs - 1,
    });
    expect(provider).toHaveBeenCalledOnce();
    let settled = false;
    void result.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(abort).toHaveBeenCalledOnce();
    const outcome = await result;
    expect(outcome).toMatchObject({ ok: false, retryable: true, code: 'timeout' });
    expect(!outcome.ok && provesNotAccepted(outcome.code)).toBe(false);
  });
});
