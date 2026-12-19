import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  isEmailSignInUrl,
  resolveTenantIdForEmailSignIn,
  extractEmailFromSignInBody,
  evaluateEmailSignInTenantGuard,
} from './_core';
import { setProductionBuildEnv } from './_core-test-env';

afterEach(() => vi.unstubAllEnvs());

describe('isEmailSignInUrl', () => {
  it('returns true for email sign-in route', () => {
    expect(isEmailSignInUrl('https://interdomestik.localhost:3000/api/auth/sign-in/email')).toBe(
      true
    );
  });

  it('returns false for non sign-in routes', () => {
    expect(
      isEmailSignInUrl('https://interdomestik.localhost:3000/api/auth/request-password-reset')
    ).toBe(false);
  });
});

describe('resolveTenantIdForEmailSignIn', () => {
  // Only the release's exact door carries sign-in context; every other host yields none, so no
  // host, cookie, header, query or default tenant can choose the sign-in tenant.
  it.each<Record<string, string>>([
    {},
    { cookie: 'tenantId=tenant_mk' },
    { 'x-tenant-id': 'tenant_ks' },
    { host: 'localhost:3000', cookie: 'tenantId=tenant_mk' },
    { host: '127.0.0.1:3000', 'x-tenant-id': 'tenant_mk' },
    { host: 'ks.localhost:3000', 'x-tenant-id': 'tenant_mk' },
    { host: 'interdomestik-web.vercel.app', cookie: 'tenantId=tenant_mk' },
    { host: 'ida.evil.test', 'x-tenant-id': 'tenant_mk' },
    { host: 'interdomestik.localhost:3000, evil.test', 'x-tenant-id': 'tenant_mk' },
    {
      host: 'evil.test',
      'x-forwarded-host': 'interdomestik.localhost:3000',
      'x-tenant-id': 'tenant_mk',
    },
  ])('takes no sign-in tenant off the door: %o', headers => {
    expect(resolveTenantIdForEmailSignIn(new Headers(headers))).toBeNull();
  });

  it('uses an explicit hint on the door and ignores a stale cookie', () => {
    const headers = new Headers({
      host: 'interdomestik.localhost:3000',
      cookie: 'tenantId=tenant_ks',
      'x-tenant-id': 'tenant_mk',
    });
    expect(resolveTenantIdForEmailSignIn(headers)).toBe('tenant_mk');
  });

  it('fails closed on the door when the forwarded host conflicts', () => {
    const headers = new Headers({
      host: 'interdomestik.localhost:3000',
      'x-forwarded-host': 'ks.localhost:3000',
      'x-tenant-id': 'tenant_mk',
    });
    expect(resolveTenantIdForEmailSignIn(headers)).toBeNull();
  });
});

describe('extractEmailFromSignInBody', () => {
  it('normalizes email from payload', () => {
    expect(extractEmailFromSignInBody({ email: '  ADMIN.KS@plan070.example.invalid  ' })).toBe(
      'admin.ks@plan070.example.invalid'
    );
  });

  it('returns null for invalid payload', () => {
    expect(extractEmailFromSignInBody({})).toBeNull();
  });
});

describe('evaluateEmailSignInTenantGuard', () => {
  it('refuses sign-in without a door host instead of using the default public tenant', async () => {
    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email',
      headers: new Headers(),
      body: { email: 'admin.ks@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'tenant_ks',
    });
    expect(result).toMatchObject({ decision: 'deny', reason: 'missing_tenant_context' });
  });
  it.each([
    {
      name: 'denies sign-in when user tenant and request tenant mismatch',
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email',
    },
    {
      name: 'leaves email OTP sign-in to the post-verification neutral tenant guard',
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email-otp',
    },
  ])('$name', async ({ url }) => {
    const result = await evaluateEmailSignInTenantGuard({
      url,
      headers: new Headers({ host: 'interdomestik.localhost:3000', 'x-tenant-id': 'tenant_mk' }),
      body: { email: 'admin.ks@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'tenant_ks',
    });
    if (url.endsWith('/sign-in/email-otp')) {
      expect(result).toBeNull();
      return;
    }
    expect(result).toEqual({
      decision: 'deny',
      code: 'WRONG_TENANT_CONTEXT',
      message: 'Wrong tenant context',
      reason: 'tenant_mismatch',
      resolvedTenantId: 'tenant_mk',
    });
  });
  it('allows a no-hint sign-in on the door without a tenant lookup', async () => {
    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email',
      headers: new Headers({ host: 'interdomestik.localhost:3000' }),
      body: { email: 'admin.ks@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'tenant_ks',
    });

    expect(result).toEqual({ decision: 'allow' });
  });

  it('allows MK sign-in through the door when explicit tenant context matches', async () => {
    setProductionBuildEnv();

    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.127.0.0.1.nip.io:3000/api/auth/sign-in/email',
      headers: new Headers({
        host: 'interdomestik.127.0.0.1.nip.io:3000',
        'x-tenant-id': 'tenant_mk',
      }),
      body: { email: 'admin.mk@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'tenant_mk',
    });

    expect(result).toEqual({ decision: 'allow' });
  });

  it('denies door sign-in when explicit tenant context mismatches the user tenant', async () => {
    setProductionBuildEnv();

    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.127.0.0.1.nip.io:3000/api/auth/sign-in/email',
      headers: new Headers({
        host: 'interdomestik.127.0.0.1.nip.io:3000',
        'x-tenant-id': 'tenant_mk',
      }),
      body: { email: 'admin.ks@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'tenant_ks',
    });

    expect(result).toEqual({
      decision: 'deny',
      code: 'WRONG_TENANT_CONTEXT',
      message: 'Wrong tenant context',
      reason: 'tenant_mismatch',
      resolvedTenantId: 'tenant_mk',
    });
  });

  it('refuses sign-in on the former pilot host even when the account tenant matches', async () => {
    const result = await evaluateEmailSignInTenantGuard({
      url: 'https://interdomestik.localhost:3000/api/auth/sign-in/email',
      headers: new Headers({ host: 'pilot.localhost:3000' }),
      body: { email: 'member.pilot.prishtina.01@plan070.example.invalid' },
      lookupUserTenantByEmail: async () => 'pilot-mk',
    });

    expect(result).toMatchObject({ decision: 'deny', code: 'WRONG_TENANT_CONTEXT' });
  });
});
