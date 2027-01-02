import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getTestInstance } from 'better-auth/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The prepared activation calls the Better Auth test adapter and waits for its matched callback.
const h = vi.hoisted(() => ({
  after: vi.fn(),
  request: vi.fn(),
  transport: vi.fn(),
}));
vi.mock('next/server', () => ({ after: h.after }));
vi.mock('@/lib/auth', () => ({ auth: { api: { requestPasswordReset: h.request } } }));
vi.mock('@/lib/auth/different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
}));
vi.mock('@/lib/email-link-origins', () => ({
  EmailLinkOriginError: Error,
  resolveTenantEmailOrigins: () => ({
    appOrigin: 'http://localhost:3000',
    authOrigin: 'http://localhost:3000',
  }),
}));
vi.mock('@interdomestik/domain-communications/email', async original => ({
  ...(await original<typeof import('@interdomestik/domain-communications/email')>()),
  isEmailSuppressed: () => false,
  configuredEmailTransports: () => ['smtp'],
  sendEmailOutcome: vi.fn(),
  sendPasswordResetEmail: vi.fn(),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'x'.repeat(32),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));

import { authProviders } from '@/lib/auth/providers';
import { sponsorMailDeps } from './_mail';

const EMAIL = 'worker@example.test';
const account = { tenantId: 'tenant_ks', subject: 'worker-id', email: EMAIL };

describe('activation from the sponsor mail outbox', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { auth } = await getTestInstance(
      {
        baseURL: 'http://localhost:3000',
        emailAndPassword: authProviders.emailAndPassword,
        user: { additionalFields: { tenantId: { type: 'string', required: false } } },
      },
      { disableTestUser: true }
    );
    const context = await auth.$context;
    await context.adapter.create({
      model: 'user',
      data: {
        id: account.subject,
        tenantId: account.tenantId,
        email: EMAIL,
        name: 'Worker',
        emailVerified: false,
      },
      forceAllowId: true,
    });
    h.request.mockImplementation(auth.api.requestPasswordReset);
  });

  it('stays unsent until the mail transport has answered', async () => {
    let notifyTransport = () => {};
    let answer = () => {};
    const transportStarted = new Promise<void>(resolve => {
      notifyTransport = resolve;
    });
    const transportOutcome = new Promise(resolve => {
      answer = () => resolve({ ok: true, transport: 'smtp' });
    });
    h.transport.mockImplementation(() => {
      notifyTransport();
      return transportOutcome;
    });
    const deps = sponsorMailDeps('tenant_ks', mintTestTenantAuthority('tenant_ks'));
    if (!deps) throw new Error('No sponsor mail dependencies');
    const settled = vi.fn();
    const delivery = deps
      .sendActivation({
        account,
        locale: 'en',
        sendBy: performance.now() + 60_000,
        deliver: h.transport,
      })
      .then(result => {
        settled(result);
        return result;
      });

    try {
      await Promise.race([
        transportStarted,
        delivery.then(() => {
          throw new Error('Activation settled before reaching the mail transport');
        }),
      ]);
      expect(h.transport).toHaveBeenCalledOnce();
      expect(settled).not.toHaveBeenCalled();
      expect(h.after).not.toHaveBeenCalled();
    } finally {
      answer();
    }
    await expect(delivery).resolves.toEqual({ ok: true, transport: 'smtp' });
  });
});
