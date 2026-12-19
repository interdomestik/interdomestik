import { afterEach, describe, expect, it } from 'vitest';

import { resolveEntryHostIdFromHeaders } from './host-id';
import {
  coerceTenantId,
  preferredLocaleForTenant,
  resolveTenantContextFromSources,
  resolveTenantIdFromSources,
} from './tenant-hosts';

describe('tenant-hosts', () => {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const originalKsHost = process.env.KS_HOST;
  const originalMkHost = process.env.MK_HOST;
  const originalAlHost = process.env.AL_HOST;
  const originalPilotHost = process.env.PILOT_HOST;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalVercelEnv = process.env.VERCEL_ENV;
  const originalDefaultPublicTenantId = process.env.DEFAULT_PUBLIC_TENANT_ID;

  afterEach(() => {
    mutableEnv.KS_HOST = originalKsHost;
    mutableEnv.MK_HOST = originalMkHost;
    mutableEnv.AL_HOST = originalAlHost;
    mutableEnv.PILOT_HOST = originalPilotHost;
    mutableEnv.NODE_ENV = originalNodeEnv;
    mutableEnv.VERCEL_ENV = originalVercelEnv;
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = originalDefaultPublicTenantId;
  });

  it('falls back to the default public tenant on neutral hosts when no other context exists', () => {
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantIdFromSources({
        host: '127.0.0.1:3000',
      })
    ).toBe('tenant_ks');
  });

  it('coerces tenantId values safely', () => {
    expect(coerceTenantId('tenant_ks')).toBe('tenant_ks');
    expect(coerceTenantId('tenant_mk')).toBe('tenant_mk');
    expect(coerceTenantId('tenant_al')).toBe('tenant_al');
    expect(coerceTenantId('pilot-mk')).toBe('pilot-mk');
    expect(coerceTenantId('tenant_nope')).toBeNull();
    expect(coerceTenantId(null)).toBeNull();
  });

  it('returns tenant-preferred locales for onboarding flows', () => {
    expect(preferredLocaleForTenant('tenant_ks')).toBe('sq');
    expect(preferredLocaleForTenant('tenant_al')).toBe('sq');
    expect(preferredLocaleForTenant('tenant_mk')).toBe('mk');
    expect(preferredLocaleForTenant('pilot-mk')).toBe('en');
  });

  it.each([
    'ks.localhost:3000',
    'mk.127.0.0.1.nip.io:3000',
    'al.interdomestik.com',
    'pilot.interdomestik.com',
    'ks.staging.interdomestik.com',
  ])('never takes a tenant from the former tenant host %s', host => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_mk';

    expect(resolveTenantContextFromSources({ host })).toEqual({
      kind: 'tenant',
      tenantId: 'tenant_mk',
      source: 'default_public',
    });
    expect(resolveEntryHostIdFromHeaders(new Headers({ host }))).toBeNull();
    expect(
      resolveEntryHostIdFromHeaders(new Headers({ 'x-forwarded-host': host }), {
        trustForwardedHost: true,
      })
    ).toBeNull();
  });

  it('ignores cookie/header/query fallback in production-sensitive mode when host is neutral', () => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantIdFromSources(
        {
          host: 'localhost:3000',
          cookieTenantId: 'tenant_mk',
          headerTenantId: 'tenant_mk',
          queryTenantId: 'tenant_mk',
        },
        { productionSensitive: true }
      )
    ).toBe('tenant_ks');
  });

  it('requires explicit opt-out for user-controlled fallback in production-like environments', () => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;

    expect(
      resolveTenantIdFromSources(
        {
          host: 'localhost:3000',
          cookieTenantId: 'tenant_mk',
          headerTenantId: 'tenant_ks',
          queryTenantId: 'tenant_ks',
        },
        { productionSensitive: false }
      )
    ).toBe('tenant_mk');
  });

  it('allows explicit loopback fallback for production-built release gates', () => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;

    expect(
      resolveTenantIdFromSources(
        {
          host: '127.0.0.1:3000',
          headerTenantId: 'tenant_mk',
        },
        { productionSensitive: true, allowLoopbackFallback: true }
      )
    ).toBe('tenant_mk');
  });

  it('uses production-sensitive tenant resolution by default', () => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantIdFromSources({
        host: 'localhost:3000',
        cookieTenantId: 'tenant_mk',
        headerTenantId: 'tenant_mk',
        queryTenantId: 'tenant_mk',
      })
    ).toBe('tenant_ks');
  });

  it('blocks query-only fallback in production-sensitive mode', () => {
    mutableEnv.NODE_ENV = 'production';
    delete mutableEnv.VERCEL_ENV;
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantIdFromSources(
        {
          host: 'localhost:3000',
          queryTenantId: 'tenant_mk',
        },
        { productionSensitive: true }
      )
    ).toBe('tenant_ks');
  });

  it('retains query fallback behavior in non-production environments', () => {
    mutableEnv.NODE_ENV = 'test';
    delete mutableEnv.VERCEL_ENV;

    expect(
      resolveTenantIdFromSources(
        {
          host: 'localhost:3000',
          queryTenantId: 'tenant_mk',
        },
        { productionSensitive: true }
      )
    ).toBe('tenant_mk');
  });
});
