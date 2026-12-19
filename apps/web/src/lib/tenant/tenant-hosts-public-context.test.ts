import { afterEach, describe, expect, it } from 'vitest';

import {
  resolveDefaultPublicTenantId,
  resolveTenantContextFromSources,
  resolveTenantIdFromSources,
} from './tenant-hosts';

describe('tenant-hosts public context', () => {
  const mutableEnv = process.env as Record<string, string | undefined>;
  const originalDefaultPublicTenantId = process.env.DEFAULT_PUBLIC_TENANT_ID;

  afterEach(() => {
    if (originalDefaultPublicTenantId === undefined) {
      delete mutableEnv.DEFAULT_PUBLIC_TENANT_ID;
      return;
    }
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = originalDefaultPublicTenantId;
  });

  it('returns public context instead of tenant for the door', () => {
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantContextFromSources({
        host: 'interdomestik.localhost:3000',
        cookieTenantId: 'tenant_mk',
        headerTenantId: 'tenant_al',
        queryTenantId: 'pilot-mk',
      })
    ).toEqual({
      kind: 'public',
      tenantId: null,
      source: 'front_door',
    });
  });

  it('no longer treats an arbitrary ida subdomain as the door', () => {
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    expect(
      resolveTenantContextFromSources({
        host: 'ida.staging.interdomestik.com:443',
        cookieTenantId: 'tenant_mk',
        headerTenantId: 'tenant_al',
        queryTenantId: 'pilot-mk',
      }).kind
    ).toBe('tenant');
  });

  it('keeps neutral fallback on the legacy default tenant path', () => {
    mutableEnv.DEFAULT_PUBLIC_TENANT_ID = 'tenant_ks';

    const sources = { host: 'example.test' };

    expect(resolveTenantContextFromSources(sources)).toEqual({
      kind: 'tenant',
      tenantId: 'tenant_ks',
      source: 'default_public',
    });
    expect(resolveTenantIdFromSources(sources)).toBe('tenant_ks');
  });

  it('keeps host alias compatibility as tenant context when other hints conflict', () => {
    expect(
      resolveTenantContextFromSources({
        host: 'ks.localhost:3000',
        cookieTenantId: 'tenant_mk',
        headerTenantId: 'tenant_mk',
        queryTenantId: 'tenant_mk',
      })
    ).toMatchObject({
      kind: 'tenant',
      tenantId: 'tenant_ks',
      source: 'compatibility_alias',
    });
  });

  it.each([{}, { DEFAULT_PUBLIC_TENANT_ID: '' }, { DEFAULT_PUBLIC_TENANT_ID: 'tenant_evil' }])(
    'fails closed on a hosted deployment without a valid DEFAULT_PUBLIC_TENANT_ID (%o)',
    env => {
      expect(() =>
        resolveDefaultPublicTenantId({ VERCEL: '1', VERCEL_ENV: 'production', ...env })
      ).toThrow('DEFAULT_PUBLIC_TENANT_ID is required');
      expect(() => resolveDefaultPublicTenantId({ VERCEL_URL: 'x.vercel.app', ...env })).toThrow(
        'DEFAULT_PUBLIC_TENANT_ID is required'
      );
    }
  );

  it('uses the configured default on a hosted deployment and KS only locally', () => {
    expect(
      resolveDefaultPublicTenantId({ VERCEL: '1', DEFAULT_PUBLIC_TENANT_ID: 'tenant_mk' })
    ).toBe('tenant_mk');
    expect(resolveDefaultPublicTenantId({})).toBe('tenant_ks');
  });
});
