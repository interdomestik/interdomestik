import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mock = vi.hoisted(() => ({
  reserve: vi.fn(),
  locale: vi.fn(),
  authorize: vi.fn(),
  finish: vi.fn(),
  read: vi.fn(),
  validReservation: vi.fn(),
  send: vi.fn(),
  suppressed: vi.fn(),
  commit: vi.fn<(result: unknown) => void>(),
}));
vi.mock('@interdomestik/database/tenant-authority-registrar', () => ({
  mintAuthDeliveryAuthority: () => ({ expiresAtMs: Date.now() + 300_000 }),
  runAuthDeliveryTransaction: async (
    authority: { expiresAtMs: number },
    scope: unknown,
    work: (tx: unknown, binding: unknown) => unknown
  ) => {
    const checkExpiry = () => {
      if (Date.now() >= authority.expiresAtMs) throw new Error('Expired delivery authority');
    };
    checkExpiry();
    const result = await work({}, scope);
    checkExpiry();
    mock.commit(result);
    return result;
  },
}));
vi.mock('./notification-deliveries/outcomes', () => ({
  reserveDeliveryOutcome: mock.reserve,
  hasBoundDeliveryReservation: mock.validReservation,
  authorizeDeliveryOutcome: mock.authorize,
  updateDeliveryOutcome: mock.finish,
  readDeliveryOutcome: mock.read,
}));
vi.mock('./recipient-locale', () => ({ resolveRecipientLocale: mock.locale }));
vi.mock('./email-transport', () => ({
  configuredEmailTransports: () => ['smtp', 'resend'],
  sendEmailOutcome: mock.send,
}));
vi.mock('./non-sending-email', () => ({ isEmailSuppressed: mock.suppressed }));

import { deliverAuthMail, renderSignInOtpEmail, type RecipientLocale } from './auth-delivery';
import { withDeliveryTimeout } from './delivery-outcome';

const scope = {
  tenantId: 'tenant_mk',
  subject: 'member-1',
  kind: 'sign_in_code',
  id: 'test-outcome',
} as const;
const setup = () => ({
  scope,
  email: 'member@example.test',
  expiresAt: Date.now() + 300_000,
  localeHint: 'sq' as const,
  render: vi.fn((locale: RecipientLocale) => renderSignInOtpEmail('123456', locale)),
});
const leaseAt = (time: number) => ({
  id: scope.id,
  leaseToken: 'lease',
  authorizedAt: new Date(time).toISOString(),
});

describe('WP-11 auth mail delivery', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    vi.resetAllMocks();
    mock.reserve.mockResolvedValue({ inserted: true, reservation: { ...scope, channel: 'email' } });
    mock.locale.mockResolvedValue('mk');
    mock.authorize.mockResolvedValue(leaseAt(Date.now()));
    mock.send.mockResolvedValue({ ok: true, transport: 'smtp' });
    mock.finish.mockImplementation((_tx, _id, finish) => Promise.resolve(finish));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('uses saved MK copy and authorizes exactly one provider before I/O', async () => {
    const mail = setup();
    await expect(deliverAuthMail(mail)).resolves.toBe('sent');
    expect(mock.locale).toHaveBeenCalledWith({}, scope.tenantId, scope.subject);
    expect(mail.render).toHaveBeenCalledWith('mk');
    expect(mock.authorize).toHaveBeenCalledBefore(mock.send);
    expect(mock.authorize.mock.calls[0]?.[2]).toBe(new Date(mail.expiresAt).toISOString());
    expect(mock.send).toHaveBeenCalledExactlyOnceWith(
      'smtp',
      mail.email,
      expect.anything(),
      expect.objectContaining({ idempotencyKey: scope.id, timeoutMs: 20_000 })
    );
  });

  it.each([false, true])(
    'closes a lease committed after authority expiry without sending (supplied reservation = %s)',
    async supplied => {
      const deliveryScope = { ...scope, kind: supplied ? 'activation' : 'password_reset' } as const;
      const reservation = { ...deliveryScope, channel: 'email' } as const;
      const mail = { ...setup(), scope: deliveryScope, expiresAt: 600_000 };
      const input = supplied ? { ...mail, reservation } : mail;
      const lease = leaseAt(299_900);
      let stored: unknown;
      mock.validReservation.mockReturnValue(true);
      mock.authorize.mockImplementationOnce(() => {
        vi.setSystemTime(299_900);
        return Promise.resolve(lease);
      });
      mock.commit.mockImplementation(result => {
        if (result === lease) vi.setSystemTime(300_100);
      });
      mock.finish.mockImplementationOnce((_tx, _id, outcome: unknown) => {
        stored = outcome;
        return Promise.resolve(outcome);
      });
      await expect(deliverAuthMail(input)).resolves.toBe('failed');
      const skipped = { state: 'skipped', causeCode: 'expired' };
      expect(stored).toEqual(skipped);
      expect(mock.finish).toHaveBeenCalledExactlyOnceWith({}, scope.id, skipped, 'lease');

      mock.authorize.mockResolvedValue(undefined);
      mock.read.mockResolvedValue(stored);
      mock.reserve.mockResolvedValue({ inserted: false, outcome: stored });
      await expect(deliverAuthMail(input)).resolves.toBe('failed');
      expect(mock.finish).toHaveBeenCalledOnce();
      expect(mock.send).not.toHaveBeenCalled();
    }
  );

  it('skips a code delivered at second 301 after a two-second issuance-to-callback delay', async () => {
    vi.setSystemTime(2_000);
    const mail = { ...setup(), expiresAt: 300_000 };
    vi.setSystemTime(301_000);
    await expect(deliverAuthMail(mail)).resolves.toBe('failed');
    expect(mock.authorize).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    expect(mock.finish.mock.calls[0]?.[2]).toEqual({ state: 'skipped', causeCode: 'expired' });
  });

  it('keeps authority for finish and readback when a slow transport times out', async () => {
    const mail = {
      ...setup(),
      scope: { ...scope, kind: 'password_reset' } as const,
      expiresAt: 600_000,
    };
    mock.authorize.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          setTimeout(resolve, 290_000, leaseAt(290_000));
        })
    );
    mock.send.mockImplementationOnce(
      (_transport, _email, _template, { timeoutMs }: { timeoutMs: number }) =>
        withDeliveryTimeout(timeoutMs, () => new Promise<never>(() => {})).catch(() => ({
          ok: false,
          retryable: true,
          code: 'smtp_ambiguous',
        }))
    );
    let finishAt = Infinity;
    mock.finish.mockImplementationOnce(() => {
      finishAt = Date.now();
      return Promise.resolve(undefined);
    });
    mock.read.mockResolvedValue({ state: 'unconfirmed', causeCode: 'acceptance_unknown' });
    const sending = deliverAuthMail(mail);
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(290_000);
    expect(mock.send).toHaveBeenCalledOnce();
    expect(mock.send.mock.calls[0]?.[3]).toHaveProperty('timeoutMs', 5_000);
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(sending).resolves.toBe('held');
    expect(finishAt).toBe(295_000);
    expect(mock.read).toHaveBeenCalledExactlyOnceWith({}, scope.id);
  });

  it('skips the preference query only for explicit accountless intake', async () => {
    const mail = setup();
    await expect(deliverAuthMail({ ...mail, scope: { ...scope, subject: null } })).resolves.toBe(
      'sent'
    );
    expect(mock.locale).not.toHaveBeenCalled();
    expect(mail.render).toHaveBeenCalledWith('sq');
  });

  it('uses the original delivery ID and account throughout an awaited send', async () => {
    const input = { ...scope, id: 'original' };
    const mail = { ...setup(), scope: input };
    mock.locale.mockImplementation(() => {
      input.id = 'changed';
      return Promise.resolve('mk');
    });
    await expect(deliverAuthMail(mail)).resolves.toBe('sent');
    expect(mock.send).toHaveBeenCalledWith(
      'smtp',
      mail.email,
      expect.anything(),
      expect.objectContaining({ idempotencyKey: 'original' })
    );
    expect(mock.finish).toHaveBeenCalledWith({}, 'original', expect.anything(), 'lease');
  });

  it('records one content-free incident and no call on reservation failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    mock.reserve.mockRejectedValue(new Error('private@example.test secret'));
    try {
      await expect(deliverAuthMail(setup())).resolves.toBe('failed');
      expect(log).toHaveBeenCalledExactlyOnceWith('Auth mail delivery incident', {
        kind: 'sign_in_code',
        reason: 'reservation_failed',
      });
      expect(mock.authorize).not.toHaveBeenCalled();
      expect(mock.send).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('records locale failure before dispatch', async () => {
    mock.locale.mockRejectedValue(new Error('locale unavailable'));
    await expect(deliverAuthMail(setup())).resolves.toBe('failed');
    expect(mock.finish).toHaveBeenCalledWith(
      {},
      scope.id,
      { state: 'failed', causeCode: 'locale_unavailable' },
      undefined
    );
    expect(mock.authorize).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
  });

  it('refuses a copied reservation before any attempt or finish', async () => {
    const mail = setup();
    mock.validReservation.mockReturnValue(false);
    await expect(
      deliverAuthMail({
        ...mail,
        reservation: { id: scope.id, kind: scope.kind, channel: 'email' },
      })
    ).resolves.toBe('failed');
    expect(mock.locale).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    expect(mock.finish).not.toHaveBeenCalled();
  });

  it('stores suppression without an attempt', async () => {
    mock.suppressed.mockReturnValue(true);
    await expect(deliverAuthMail(setup())).resolves.toBe('suppressed');
    expect(mock.finish).toHaveBeenCalledWith(
      {},
      scope.id,
      { state: 'skipped', causeCode: 'suppressed' },
      undefined
    );
    expect(mock.send).not.toHaveBeenCalled();
  });

  it.each([
    ['smtp_pre_acceptance', { state: 'failed', causeCode: 'provider_refused' }, 'failed'],
    ['smtp_ambiguous', { state: 'unconfirmed', causeCode: 'acceptance_unknown' }, 'held'],
  ])('stores %s after one attempt', async (code, finish, result) => {
    mock.send.mockResolvedValue({ ok: false, retryable: false, code });
    await expect(deliverAuthMail(setup())).resolves.toBe(result);
    expect(mock.finish).toHaveBeenCalledWith({}, scope.id, finish, 'lease');
    expect(mock.send).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    'reads back a lost finish (committed = %s) and never retries the provider',
    async committed => {
      const outcome = { state: committed ? 'sent' : 'dispatching', causeCode: null };
      mock.finish.mockRejectedValue(new Error('lost finish'));
      mock.read.mockResolvedValue(outcome);
      const mail = setup();
      const expected = committed ? 'sent' : 'held';
      await expect(deliverAuthMail(mail)).resolves.toBe(expected);
      expect(mock.read).toHaveBeenCalledWith({}, scope.id);
      mock.reserve.mockResolvedValue({ inserted: false, outcome });
      await expect(deliverAuthMail(mail)).resolves.toBe(expected);
      expect(mock.send).toHaveBeenCalledOnce();
    }
  );
});
