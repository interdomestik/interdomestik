import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getTestInstance } from 'better-auth/test';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The outbox marks an activation "sent" on the answer of `deliverSponsorMail`. The chain from there
// to the mail transport is real, Better Auth included; only its edges are replaced.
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
  resolveTenantEmailOrigins: () => ({ appOrigin: 'https://tenant.example' }),
}));
vi.mock('@interdomestik/domain-communications/email', () => ({
  isEmailSuppressed: () => false,
  sendEmail: vi.fn(),
  sendPasswordResetEmail: h.transport,
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/roster-crypto', () => ({
  readSponsorRosterSecret: () => 'x'.repeat(32),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsors/sponsor-jobs', () => ({
  sponsorCredentialCheck: () => vi.fn(),
}));

import { authProviders } from '@/lib/auth/providers';
import { deliverSponsorMail } from '@interdomestik/domain-membership-billing/sponsors/mail-sender';
import { sponsorMailDeps } from './_mail';

const EMAIL = 'worker@example.test';

describe('activation from the sponsor mail outbox', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    const { auth } = await getTestInstance(
      { emailAndPassword: authProviders.emailAndPassword },
      { disableTestUser: true }
    );
    const context = await auth.$context;
    await context.adapter.create({
      model: 'user',
      data: { email: EMAIL, name: 'Worker', emailVerified: false },
      forceAllowId: false,
    });
    h.request.mockImplementation(auth.api.requestPasswordReset);
  });

  it('stays unsent until the mail transport has answered', async () => {
    let answer = () => {};
    h.transport.mockReturnValue(
      new Promise(resolve => {
        answer = () => resolve({ success: true, id: 'mail' });
      })
    );
    const deps = sponsorMailDeps('tenant_ks', mintTestTenantAuthority('tenant_ks'));
    if (!deps) throw new Error('No sponsor mail dependencies');
    const mail = { kind: 'activation', recipient: EMAIL, check: { send: true } } as Parameters<
      typeof deliverSponsorMail
    >[0];
    const settled = vi.fn();
    const delivery = deliverSponsorMail(mail, deps).then(result => {
      settled(result);
      return result;
    });

    await vi.waitFor(() => expect(h.transport).toHaveBeenCalledOnce());
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(settled).not.toHaveBeenCalled();
    expect(h.after).not.toHaveBeenCalled();

    answer();
    await expect(delivery).resolves.toEqual({ state: 'sent' });
  });
});
