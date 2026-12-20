// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { localMocks } from './better-auth-local-mocks.test-support';

// The positive authority handoff on Better Auth 1.7: the request hook issues the onboarding intent,
// and the user-create database hook (not a seed) assigns role and tenant on /sign-up/email and on a
// first /sign-in/email-otp. Injected authority fields never reach the row; /update-user refuses them.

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
    await vi.waitFor(() => expect(localMocks.otp).toHaveBeenCalledTimes(1));
    const otp = String(localMocks.otp.mock.calls[0]?.[1]);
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
