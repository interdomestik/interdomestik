import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  requestReset: vi.fn(),
  release: vi.fn(),
  deliver: vi.fn(),
  close: vi.fn(),
}));
vi.mock('@/app/api/webhooks/paddle/paddle-onboarding', () => ({
  requestPasswordResetOnboarding: hoisted.requestReset,
}));
vi.mock('./auth/different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: hoisted.release,
}));
vi.mock('@interdomestik/domain-communications/auth-delivery', () => ({
  deliverAuthMail: hoisted.deliver,
  finishUnsentActivation: hoisted.close,
}));

import { sendMemberActivationInvite } from './member-activation-invite';
import { authProviders } from './auth/providers';
import { registerActivationMailBinding } from './auth/mail-delivery-binding';

const reservation = { id: 'outcome-1', kind: 'activation' as const, channel: 'email' as const };
const delivery = registerActivationMailBinding(
  {
    tenantId: 'tenant_mk',
    subject: 'user-1',
    email: 'member@example.test',
  },
  reservation.id,
  reservation
);
const account = { tenantId: delivery.tenantId, id: delivery.subject, email: delivery.email };
const resetCallback = (user = account) =>
  authProviders.emailAndPassword.sendResetPassword({
    user,
    token: 'synthetic-token',
    url: 'http://ida.localhost:3000/api/auth/reset-password/synthetic-token?callbackURL=/sq/reset-password',
  });

describe('sendMemberActivationInvite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.requestReset.mockResolvedValue(undefined);
    hoisted.release.mockResolvedValue(true);
    hoisted.close.mockResolvedValue('failed');
  });

  it('rejects a copy of the committed binding before requesting another link', async () => {
    await expect(
      sendMemberActivationInvite({
        email: delivery.email,
        tenantId: delivery.tenantId,
        delivery: { ...delivery },
      })
    ).resolves.toEqual({ sent: false, reason: 'delivery_failed' });
    expect(hoisted.requestReset).not.toHaveBeenCalled();
    expect(hoisted.close).not.toHaveBeenCalled();
  });

  it.each(['sent', 'held', 'failed'] as const)(
    'reports actual %s callback delivery',
    async outcome => {
      hoisted.requestReset.mockImplementation(() => resetCallback());
      hoisted.deliver.mockResolvedValue(outcome);
      await expect(
        sendMemberActivationInvite({ email: delivery.email, tenantId: delivery.tenantId, delivery })
      ).resolves.toEqual(
        outcome === 'sent' ? { sent: true } : { sent: false, reason: 'delivery_failed' }
      );
      expect(hoisted.deliver).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          scope: {
            id: delivery.id,
            tenantId: delivery.tenantId,
            subject: delivery.subject,
            kind: 'activation',
          },
          email: delivery.email,
          reservation,
        })
      );
      expect(hoisted.close).not.toHaveBeenCalled();
    }
  );

  it.each([
    {},
    { id: 'different-account' },
    { tenantId: 'tenant_ks' },
    { email: 'other@example.test' },
  ])('refuses generic acknowledgement with no exact delivery callback (%j)', async change => {
    if (Object.keys(change).length)
      hoisted.requestReset.mockImplementation(() => resetCallback({ ...account, ...change }));
    await expect(
      sendMemberActivationInvite({ email: delivery.email, tenantId: delivery.tenantId, delivery })
    ).resolves.toEqual({ sent: false, reason: 'delivery_failed' });
    expect(hoisted.deliver).not.toHaveBeenCalled();
    expect(hoisted.close).toHaveBeenCalledOnce();
  });

  it.each(['tenant_ks', 'tenant_mk'])(
    'requests a password-set link for %s members on their own tenant',
    async tenantId => {
      await expect(
        sendMemberActivationInvite({ email: 'm@example.com', tenantId })
      ).resolves.toEqual({ sent: true });
      expect(hoisted.requestReset).toHaveBeenCalledWith({ email: 'm@example.com', tenantId });
    }
  );

  it('refuses an unknown tenant instead of using another host', async () => {
    await expect(
      sendMemberActivationInvite({ email: 'm@example.com', tenantId: 'tenant_xx' })
    ).resolves.toEqual({ sent: false, reason: 'unknown_tenant' });
    expect(hoisted.requestReset).not.toHaveBeenCalled();
  });

  it('reports a failed reset request without throwing', async () => {
    hoisted.requestReset.mockRejectedValue(new Error('auth unavailable'));
    await expect(
      sendMemberActivationInvite({ email: 'm@example.com', tenantId: 'tenant_ks' })
    ).resolves.toEqual({ sent: false, reason: 'delivery_failed' });
  });
  it('does not report a suppressed reset invite as sent', async () => {
    vi.stubEnv('PLAYWRIGHT', '0');
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', '0');
    try {
      await expect(
        sendMemberActivationInvite({ email: 'member@other.invalid', tenantId: 'tenant_ks' })
      ).resolves.toEqual({ sent: false, reason: 'email_suppressed' });
      expect(hoisted.requestReset).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('preserves opted-in automated activation through the loopback catcher', async () => {
    vi.stubEnv('PLAYWRIGHT', '1');
    vi.stubEnv('E2E_SMTP_HOST', '127.0.0.1');
    try {
      await expect(
        sendMemberActivationInvite({ email: 'member@other.invalid', tenantId: 'tenant_ks' })
      ).resolves.toEqual({ sent: true });
      expect(hoisted.requestReset).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllEnvs();
    }
  });
});
