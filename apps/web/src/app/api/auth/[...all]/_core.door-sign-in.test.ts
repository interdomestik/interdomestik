import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveTenantContext } from '@/lib/tenant/tenant-context';

import { evaluateEmailSignInTenantGuard, resolveTenantIdForEmailSignIn } from './_core';

const PROD = { VERCEL: '1', VERCEL_ENV: 'production' } as const;
const WRONG_CONTEXT = {
  decision: 'deny',
  code: 'WRONG_TENANT_CONTEXT',
  message: 'Wrong tenant context',
} as const;

function stubEnv(env: Readonly<Record<string, string>>): void {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

type AccountTenant = 'tenant_ks' | 'tenant_mk';

function signInOn(
  host: string,
  lookup = vi.fn((): Promise<AccountTenant> => Promise.resolve('tenant_ks'))
) {
  return evaluateEmailSignInTenantGuard({
    url: `https://${host}/api/auth/sign-in/email`,
    headers: new Headers({ host, cookie: 'tenantId=tenant_ks' }),
    body: { email: 'member.ks@interdomestik.test' },
    lookupUserTenantByEmail: lookup,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('auth core sign-in on the one door', () => {
  it('admits a no-hint sign-in on the production apex without a tenant lookup', async () => {
    stubEnv(PROD);
    const lookup = vi.fn(() => Promise.resolve('tenant_ks' as const));

    expect(await signInOn('interdomestik.com', lookup)).toEqual({ decision: 'allow' });
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    'www.interdomestik.com',
    'ida.interdomestik.com',
    'app.interdomestik.com',
    'interdomestik-web.vercel.app',
    'staging.interdomestik.com',
  ])('refuses production sign-in on %s', async host => {
    stubEnv({ ...PROD, VERCEL_URL: host });
    const lookup = vi.fn(() => Promise.resolve('tenant_ks' as const));

    expect(await signInOn(host, lookup)).toMatchObject(WRONG_CONTEXT);
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each(['ida.localhost:3000', 'ida.127.0.0.1.nip.io:3000'])(
    'refuses local sign-in on the retired door %s',
    async host => {
      expect(await signInOn(host)).toMatchObject(WRONG_CONTEXT);
    }
  );

  it.each([
    'ks.localhost:3000',
    'mk.127.0.0.1.nip.io:3000',
    'al.localhost:3000',
    'pilot.localhost:3000',
  ])('refuses local sign-in on the former tenant host %s', async host => {
    const lookup = vi.fn(() => Promise.resolve('tenant_ks' as const));

    expect(await signInOn(host, lookup)).toMatchObject(WRONG_CONTEXT);
    expect(lookup).not.toHaveBeenCalled();
  });

  it.each([
    'ks.interdomestik.com',
    'mk.interdomestik.com',
    'al.interdomestik.com',
    'pilot.interdomestik.com',
  ])('refuses production sign-in on the former tenant host %s', async host => {
    stubEnv({ ...PROD, DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks' });

    expect(await signInOn(host)).toMatchObject(WRONG_CONTEXT);
  });

  it.each(['tenant_ks', 'tenant_mk'] as const)(
    'lets a %s account sign in on the one door and land in its own tenant',
    async accountTenant => {
      stubEnv({ ...PROD, DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks' });
      const lookup = vi.fn(() => Promise.resolve(accountTenant));

      expect(await signInOn('interdomestik.com', lookup)).toEqual({ decision: 'allow' });
      expect(lookup).not.toHaveBeenCalled();

      // After sign-in the session alone decides the tenant; the door names none.
      const door = new Request('https://interdomestik.com/sq/member', {
        headers: { host: 'interdomestik.com', cookie: 'tenantId=tenant_al' },
      });
      expect(resolveTenantContext(door, { user: { tenantId: accountTenant } })).toMatchObject({
        status: 'resolved',
        access_tenant_id: accountTenant,
        host_id: null,
      });
    }
  );

  it('uses a validated door sign-in hint over stale tenant cookies', () => {
    expect(
      resolveTenantIdForEmailSignIn(
        new Headers({
          host: 'interdomestik.localhost:3000',
          cookie: 'tenantId=tenant_ks; better-auth.session_token=stale',
        }),
        { additionalData: { tenantId: 'tenant_mk' } }
      )
    ).toBe('tenant_mk');
  });

  it('fails closed on invalid door sign-in hints even with stale cookies', () => {
    expect(
      resolveTenantIdForEmailSignIn(
        new Headers({ host: 'interdomestik.localhost:3000', cookie: 'tenantId=tenant_mk' }),
        { additionalData: { tenantId: 'evil_tenant' } }
      )
    ).toBeNull();
  });

  it('allows door sign-in when the validated hint matches the user tenant', async () => {
    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email',
      headers: new Headers({
        host: 'interdomestik.localhost:3000',
        cookie: 'tenantId=tenant_ks; better-auth.session_token=stale',
      }),
      body: {
        email: 'admin.mk@plan070.example.invalid',
        additionalData: { tenantId: 'tenant_mk' },
      },
      lookupUserTenantByEmail: () => Promise.resolve('tenant_mk' as const),
    });

    expect(result).toEqual({ decision: 'allow' });
  });
});
