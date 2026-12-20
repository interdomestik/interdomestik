// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

// Better Auth 1.7 resolves a dynamic baseURL from the request Host and ignores X-Forwarded-Host and
// X-Forwarded-Proto unless `advanced.trustedProxyHeaders` is set, which the app does not set. This
// runs the app's hosted auth config (`authConfig.baseURL` / `trustedOrigins`) on the library and
// reads the origin it chose from the GitHub redirect_uri: the request's own host when it is on the
// environment's list, else the configured fallback; https always.

vi.mock('next/server', () => ({ after: () => undefined }));
vi.mock('./member-number-session-hook', () => ({ runMemberNumberSessionHook: vi.fn() }));
vi.mock('./member-number-user-create-hook', () => ({ runMemberNumberUserCreateHook: vi.fn() }));
vi.mock('./different-email-recovery-store', () => ({
  releaseResetMailIfCurrent: () => Promise.resolve(true),
  verifyResetMailbox: () => Promise.resolve(),
}));
vi.mock('../email', () => ({
  normalizeSignInOtpLocale: () => 'en',
  sendPasswordResetEmail: vi.fn(),
  sendSignInOtpEmail: vi.fn(),
}));

import { localAuth } from './better-auth-sqlite.test-support';

async function hostedAuth(environment: 'staging' | 'production') {
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('VERCEL_ENV', environment === 'staging' ? 'preview' : 'production');
  vi.stubEnv('VERCEL_TARGET_ENV', '');
  vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', '');
  vi.stubEnv(
    'BETTER_AUTH_URL',
    environment === 'staging'
      ? 'https://staging.interdomestik.com'
      : 'https://ida.interdomestik.com'
  );
  vi.resetModules();
  const { authConfig } = await import('./config');
  const { auth } = localAuth({
    store: 'memory',
    baseURL: authConfig.baseURL,
    trustedOrigins: authConfig.trustedOrigins,
  });
  return { auth, authConfig };
}

async function redirectOrigin(
  auth: ReturnType<typeof localAuth>['auth'],
  url: string,
  headers: Record<string, string>
) {
  const response = await auth.handler(
    new Request(`${url}/api/auth/sign-in/social`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ provider: 'github', callbackURL: '/done', disableRedirect: true }),
    })
  );
  expect(response.status, await response.clone().text()).toBe(200);
  const { url: authorize } = (await response.json()) as { url: string };
  return new URL(new URL(authorize).searchParams.get('redirect_uri')!).origin;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe('hosted auth origin under Better Auth 1.7 (no trusted proxy headers)', () => {
  it('serves each staging door and tenant host from its own Host', async () => {
    const { auth, authConfig } = await hostedAuth('staging');
    expect(authConfig.baseURL).toMatchObject({ fallback: 'https://staging.interdomestik.com' });
    for (const host of [
      'staging.interdomestik.com',
      'ks.staging.interdomestik.com',
      'mk.staging.interdomestik.com',
    ]) {
      const origin = `https://${host}`;
      expect(await redirectOrigin(auth, origin, { host, origin })).toBe(origin);
      // A forwarded proto of http never downgrades the origin.
      expect(
        await redirectOrigin(auth, origin, { host, origin, 'x-forwarded-proto': 'http' })
      ).toBe(origin);
    }
  });

  it('ignores X-Forwarded-Host: an internal Host falls back to the configured door', async () => {
    const { auth } = await hostedAuth('staging');
    const origin = 'https://ks.staging.interdomestik.com';
    expect(
      await redirectOrigin(auth, 'http://10.0.0.7:3000', {
        host: '10.0.0.7:3000',
        origin,
        'x-forwarded-host': 'ks.staging.interdomestik.com',
        'x-forwarded-proto': 'https',
      })
    ).toBe('https://staging.interdomestik.com');
  });

  it('never adopts an off-list Host, forwarded or direct', async () => {
    const { auth } = await hostedAuth('production');
    const origin = 'https://ida.interdomestik.com';
    expect(await redirectOrigin(auth, origin, { host: 'ida.interdomestik.com', origin })).toBe(
      origin
    );
    expect(
      await redirectOrigin(auth, 'https://evil.example', { host: 'evil.example', origin })
    ).toBe(origin);
    expect(
      await redirectOrigin(auth, origin, {
        host: 'ida.interdomestik.com',
        origin,
        'x-forwarded-host': 'staging.interdomestik.com',
      })
    ).toBe(origin);
  });
});
