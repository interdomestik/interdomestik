import { afterEach, describe, expect, it } from 'vitest';

import { resolveTenantContext } from './tenant-context';

const SESSION_KS = { user: { tenantId: 'tenant_ks' } };
const SESSION_MK = { user: { tenantId: 'tenant_mk' } };

const request = (url: string, headers: HeadersInit): Request => new Request(url, { headers });

describe('resolveTenantContext', () => {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalDefaultPublicTenantId = process.env.DEFAULT_PUBLIC_TENANT_ID;
  const restoreEnv = (key: string, value: string | undefined): void => {
    if (value === undefined) {
      delete mutableEnv[key];
      return;
    }
    mutableEnv[key] = value;
  };

  afterEach(() => {
    restoreEnv('NODE_ENV', originalNodeEnv);
    restoreEnv('VERCEL_ENV', originalVercelEnv);
    restoreEnv('DEFAULT_PUBLIC_TENANT_ID', originalDefaultPublicTenantId);
  });

  it('resolves the tenant contexts from session truth alone', () => {
    expect(
      resolveTenantContext(
        request('https://interdomestik.localhost/member', { host: 'ks.localhost:3000' }),
        {
          user: { tenantId: 'tenant_ks', legalTenantId: 'tenant_mk' },
        }
      )
    ).toEqual({
      status: 'resolved',
      host_id: null,
      booking_tenant_id: 'tenant_ks',
      access_tenant_id: 'tenant_ks',
      legal_tenant_id: 'tenant_mk',
      source: 'session',
    });
  });

  it('lets the session tenant override cookie, header, and query booking hints', () => {
    const result = resolveTenantContext(
      request('https://interdomestik.localhost/member?tenantId=tenant_mk', {
        cookie: 'tenantId=tenant_mk',
        host: 'localhost:3000',
        'x-tenant-id': 'tenant_mk',
      }),
      SESSION_KS
    );

    expect(result.status).toBe('resolved');
    expect(result.booking_tenant_id).toBe('tenant_ks');
    expect(result.access_tenant_id).toBe('tenant_ks');
    expect(result.source).toBe('session');
  });

  it('takes no host id from a forwarded host, trusted or not', () => {
    const req = request('https://interdomestik.localhost/member', {
      host: 'interdomestik.localhost:3000',
      'x-forwarded-host': 'ks.localhost:3000',
    });

    expect(resolveTenantContext(req, SESSION_KS)).toMatchObject({ host_id: null });
    expect(resolveTenantContext(req, SESSION_KS, { trustForwardedHost: true })).toMatchObject({
      host_id: null,
      status: 'resolved',
    });
  });

  it.each<Record<string, string>>([
    { host: 'ks.localhost:3000' },
    { host: 'ks.interdomestik.com' },
    { host: 'ks.staging.interdomestik.com' },
    { host: 'interdomestik.localhost:3000', 'x-forwarded-host': 'ks.localhost:3000' },
    { host: 'interdomestik.com', cookie: 'tenantId=tenant_ks', 'x-tenant-id': 'tenant_ks' },
  ])('never switches an MK session to KS through any host: %o', headers => {
    const result = resolveTenantContext(
      request('https://interdomestik.localhost/member?tenantId=tenant_ks', headers),
      SESSION_MK,
      { trustForwardedHost: true }
    );

    expect(result).toMatchObject({
      status: 'resolved',
      host_id: null,
      booking_tenant_id: 'tenant_mk',
      access_tenant_id: 'tenant_mk',
      legal_tenant_id: 'tenant_mk',
      source: 'session',
    });
  });

  it('reports missing session tenant without widening access on neutral hosts', () => {
    delete mutableEnv.DEFAULT_PUBLIC_TENANT_ID;

    const result = resolveTenantContext(
      request('https://interdomestik.localhost/member', { host: 'interdomestik.localhost:3000' }),
      null
    );

    expect(result).toEqual({
      status: 'missing_session_tenant',
      host_id: null,
      booking_tenant_id: null,
      access_tenant_id: null,
      legal_tenant_id: null,
      source: 'front_door',
    });
  });
});
