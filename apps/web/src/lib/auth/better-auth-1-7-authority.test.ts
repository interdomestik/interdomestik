// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The positive authority handoff on Better Auth 1.7: the request hook issues the onboarding intent,
// and the user-create database hook (not a seed) assigns role and tenant on /sign-up/email and on a
// first /sign-in/email-otp. Injected authority fields never reach the row; /update-user refuses them.

const mocks = vi.hoisted(() => ({ otp: vi.fn() }));
vi.mock('next/server', () => ({
  after: (callback: () => Promise<void>) => {
    void callback();
  },
}));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: () => Promise.resolve(),
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: vi.fn(),
  sendSignInOtpEmail: mocks.otp,
}));
vi.mock('@/lib/tenant/public-admission-tenant', () => ({
  resolvePublicAdmissionTenant: () => 'tenant_ks',
}));
vi.mock('@/lib/tenant/public-intake-admission', () => ({
  isPublicIntakeOpenForTenant: () => Promise.resolve(true),
}));

import { cookieOf, localAuth, post, type StoreKind } from './better-auth-sqlite.test-support';

const onboarding = { tenant: 'tenant_ks', mode: 'deferred' };
const injected = { role: 'super_admin', tenantId: 'tenant_mk', branchId: 'branch-x' };
const authority = {
  role: 'member',
  tenantId: 'tenant_ks',
  tenantClassificationPending: true,
};

function openAuth(store: StoreKind) {
  return localAuth({ store, env: { IDENTITY_PUBLIC_SIGN_UP: 'open' } }).auth;
}

async function stored(auth: ReturnType<typeof openAuth>, email: string) {
  return (await (await auth.$context).internalAdapter.findUserByEmail(email))?.user ?? null;
}

describe.each<StoreKind>(['memory', 'drizzle-sqlite'])('authority handoff (%s)', store => {
  beforeEach(() => vi.clearAllMocks());

  it('/sign-up/email creates a deferred member of the issued tenant only', async () => {
    const auth = openAuth(store);
    const email = 'signup@example.test';
    const response = await post(auth, '/sign-up/email', {
      email,
      password: 'Sign-up-Passw0rd!',
      name: 'Sign Up',
      onboarding,
      ...injected,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await stored(auth, email)).toMatchObject({ ...authority, branchId: null });
  });

  it('/sign-up/email without an onboarding selector creates nothing', async () => {
    const auth = openAuth(store);
    const response = await post(auth, '/sign-up/email', {
      email: 'no-selector@example.test',
      password: 'Sign-up-Passw0rd!',
      name: 'No Selector',
    });
    expect(response.status).toBe(400);
    expect(await stored(auth, 'no-selector@example.test')).toBeNull();
  });

  it('a first /sign-in/email-otp creates a deferred member and a session', async () => {
    const auth = openAuth(store);
    const email = 'otp-first@example.test';
    expect(
      (await post(auth, '/email-otp/send-verification-otp', { email, type: 'sign-in' })).status
    ).toBe(200);
    await vi.waitFor(() => expect(mocks.otp).toHaveBeenCalledTimes(1));
    const otp = String(mocks.otp.mock.calls[0]?.[1]);
    const response = await post(auth, '/sign-in/email-otp', {
      email,
      otp,
      onboarding,
      ...injected,
    });
    expect(response.status, await response.clone().text()).toBe(200);
    expect(await stored(auth, email)).toMatchObject({ ...authority, emailVerified: true });

    const update = await post(
      auth,
      '/update-user',
      { name: 'Renamed', role: 'super_admin' },
      { cookie: cookieOf(response) }
    );
    expect(update.status).toBe(400);
    expect(await stored(auth, email)).toMatchObject({ ...authority, name: '' });
  });
});
