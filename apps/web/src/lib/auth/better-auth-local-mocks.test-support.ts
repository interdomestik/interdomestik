import { vi } from 'vitest';

/**
 * The module mocks every Better Auth 1.7 local-store test shares. Import it before
 * better-auth-sqlite.test-support so these replace the modules the app's auth configuration loads:
 * deferred work runs at once, mail is captured, the Postgres-only recovery store and member-number
 * hooks are inert, and public admission resolves the Kosovo tenant with intake open.
 */
export const localMocks = { mail: vi.fn(), otp: vi.fn() };

vi.mock('next/server', () => ({
  after: (callback: () => Promise<void>) => {
    void callback();
  },
}));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./member-sign-in-fence-reader', () => ({
  memberSignInClosed: () => Promise.resolve(false),
  mailboxSignInClosed: () => Promise.resolve(false),
}));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: () => Promise.resolve(),
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: localMocks.mail,
  sendSignInOtpEmail: localMocks.otp,
}));
vi.mock('@/lib/tenant/public-admission-tenant', () => ({
  resolvePublicAdmissionTenant: () => 'tenant_ks',
}));
vi.mock('@/lib/tenant/public-intake-admission', () => ({
  isPublicIntakeOpenForTenant: () => Promise.resolve(true),
}));
