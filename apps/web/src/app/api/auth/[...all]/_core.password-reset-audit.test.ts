import { afterEach, describe, expect, it, vi } from 'vitest';

import { getPasswordResetAuditEventFromUrl, resolveTenantIdForPasswordResetAudit } from './_core';
import { setProductionBuildEnv } from './_core-test-env';

afterEach(() => vi.unstubAllEnvs());

describe('getPasswordResetAuditEventFromUrl', () => {
  it('returns audit payload for password reset route', () => {
    const event = getPasswordResetAuditEventFromUrl(
      'https://interdomestik-web.vercel.app/api/auth/request-password-reset'
    );

    expect(event).toEqual({
      action: 'auth.password_reset_requested',
      entityType: 'auth',
      metadata: { route: '/api/auth/request-password-reset' },
    });
  });

  it('returns null for other auth routes', () => {
    const event = getPasswordResetAuditEventFromUrl(
      'https://interdomestik-web.vercel.app/api/auth/sign-in/email'
    );

    expect(event).toBeNull();
  });
});

describe('resolveTenantIdForPasswordResetAudit', () => {
  const URL_ =
    'https://interdomestik.localhost:3000/api/auth/request-password-reset?tenantId=tenant_mk';

  // Off the door a reset request carries no tenant: the account's own tenant records it later.
  it.each<Record<string, string>>([
    { host: 'ks.localhost:3000' },
    { host: 'localhost:3000', cookie: 'tenantId=tenant_mk' },
    { host: '127.0.0.1:3000', 'x-tenant-id': 'tenant_mk' },
    { host: 'interdomestik-web.vercel.app', 'x-tenant-id': 'tenant_mk' },
    {
      host: 'evil.test',
      'x-forwarded-host': 'interdomestik.localhost:3000',
      'x-tenant-id': 'tenant_mk',
    },
    {},
  ])('takes no tenant off the door: %o', headers => {
    setProductionBuildEnv();
    expect(resolveTenantIdForPasswordResetAudit(URL_, new Headers(headers))).toBeNull();
  });

  it('uses explicit tenant context on the door in production builds', () => {
    setProductionBuildEnv();
    const headers = new Headers({
      host: 'interdomestik.127.0.0.1.nip.io:3000',
      'x-tenant-id': 'tenant_mk',
    });

    expect(
      resolveTenantIdForPasswordResetAudit(
        'https://interdomestik.127.0.0.1.nip.io:3000/api/auth/request-password-reset',
        headers
      )
    ).toBe('tenant_mk');
  });

  it('ignores query tenant context on the door in production builds', () => {
    setProductionBuildEnv();
    const headers = new Headers({ host: 'interdomestik.127.0.0.1.nip.io:3000' });

    expect(
      resolveTenantIdForPasswordResetAudit(
        'https://interdomestik.127.0.0.1.nip.io:3000/api/auth/request-password-reset?tenantId=tenant_mk',
        headers
      )
    ).toBeNull();
  });

  it('fails closed on door when forwarded host conflicts', () => {
    setProductionBuildEnv();
    const headers = new Headers({
      host: 'interdomestik.127.0.0.1.nip.io:3000',
      'x-forwarded-host': 'ks.localhost:3000',
      'x-tenant-id': 'tenant_mk',
    });

    expect(
      resolveTenantIdForPasswordResetAudit(
        'https://interdomestik.127.0.0.1.nip.io:3000/api/auth/request-password-reset',
        headers
      )
    ).toBeNull();
  });
});
