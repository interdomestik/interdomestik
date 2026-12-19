import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ requestPasswordReset: vi.fn() }));

vi.mock('@/lib/auth', () => ({
  auth: { api: { requestPasswordReset: hoisted.requestPasswordReset } },
}));

import { sendMemberActivationInvite } from './member-activation-invite';

const LOCAL = 'http://localhost:3000';

/**
 * The activation invite through its real password-reset onboarding helper; only the Better Auth
 * client is replaced. It pins the link each tenant receives and the refusals, whatever module
 * holds the helper.
 */
describe('sendMemberActivationInvite through the password-reset onboarding', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.requestPasswordReset.mockResolvedValue(undefined);
    // A local deployment: recipients are open and the link stays on this deployment's auth origin.
    for (const key of ['VERCEL', 'VERCEL_URL', 'VERCEL_ENV', 'VERCEL_TARGET_ENV']) {
      vi.stubEnv(key, '');
    }
    for (const key of ['INTERDOMESTIK_DEPLOY_ENV', 'NEXT_PUBLIC_APP_URL', 'E2E_SMTP_HOST']) {
      vi.stubEnv(key, '');
    }
    for (const key of ['KS_HOST', 'MK_HOST', 'AL_HOST', 'PILOT_HOST']) vi.stubEnv(key, '');
    vi.stubEnv('BETTER_AUTH_URL', LOCAL);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ['tenant_ks', 'sq'],
    ['tenant_mk', 'mk'],
  ])('sends a %s member a reset link on this deployment in %s', async (tenantId, locale) => {
    await expect(
      sendMemberActivationInvite({ email: 'member@example.com', tenantId })
    ).resolves.toEqual({ sent: true });

    expect(hoisted.requestPasswordReset).toHaveBeenCalledTimes(1);
    expect(hoisted.requestPasswordReset).toHaveBeenCalledWith({
      body: { email: 'member@example.com', redirectTo: `${LOCAL}/${locale}/reset-password` },
    });
  });

  it('refuses an unknown tenant without minting a token', async () => {
    await expect(
      sendMemberActivationInvite({ email: 'member@example.com', tenantId: 'tenant_xx' })
    ).resolves.toEqual({ sent: false, reason: 'unknown_tenant' });
    expect(hoisted.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('reports a delivery failure when no origin of this deployment can be established', async () => {
    vi.stubEnv('BETTER_AUTH_URL', '');

    await expect(
      sendMemberActivationInvite({ email: 'member@example.com', tenantId: 'tenant_ks' })
    ).resolves.toEqual({ sent: false, reason: 'delivery_failed' });
    expect(hoisted.requestPasswordReset).not.toHaveBeenCalled();
  });

  it('reports a delivery failure when Better Auth rejects the request', async () => {
    hoisted.requestPasswordReset.mockRejectedValueOnce(new Error('auth down'));

    await expect(
      sendMemberActivationInvite({ email: 'member@example.com', tenantId: 'tenant_ks' })
    ).resolves.toEqual({ sent: false, reason: 'delivery_failed' });
  });
});
