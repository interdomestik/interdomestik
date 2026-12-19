import { afterEach, describe, expect, it, vi } from 'vitest';

import { normalizeTenantHost, resolveTenantHostContext } from './tenant-front-door';

const PUBLIC_DOOR = { kind: 'public', tenantId: null, source: 'front_door' } as const;
const UNKNOWN = { kind: 'unknown', tenantId: null, source: 'unknown_host' } as const;

function stubHosted(vercelEnv: 'production' | 'preview'): void {
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('VERCEL_ENV', vercelEnv);
}

describe('tenant-front-door', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('normalizes scheme, port, path, casing, and trailing dots', () => {
    expect(normalizeTenantHost('HTTPS://INTERDOMESTIK.LOCALHOST:3000/sq/login.')).toBe(
      'interdomestik.localhost'
    );
    expect(normalizeTenantHost('interdomestik.127.0.0.1.nip.io:3000')).toBe(
      'interdomestik.127.0.0.1.nip.io'
    );
    expect(normalizeTenantHost('interdomestik.localhost.')).toBe('interdomestik.localhost');
  });

  it('resolves the local door spellings as public no-tenant context', () => {
    expect(resolveTenantHostContext('interdomestik.localhost:3000')).toEqual(PUBLIC_DOOR);
    expect(resolveTenantHostContext('interdomestik.127.0.0.1.nip.io:3000')).toEqual(PUBLIC_DOOR);
  });

  it('resolves only the apex as the production door', () => {
    stubHosted('production');

    expect(resolveTenantHostContext('interdomestik.com')).toEqual(PUBLIC_DOOR);
    for (const host of [
      'www.interdomestik.com',
      'ida.interdomestik.com',
      'interdomestik-web.vercel.app',
      'staging.interdomestik.com',
      'interdomestik.localhost:3000',
    ]) {
      expect(resolveTenantHostContext(host)).toEqual(UNKNOWN);
    }
  });

  it('resolves only staging.interdomestik.com as the staging door', () => {
    stubHosted('preview');

    expect(resolveTenantHostContext('staging.interdomestik.com')).toEqual(PUBLIC_DOOR);
    expect(resolveTenantHostContext('interdomestik.com')).toEqual(UNKNOWN);
  });

  it('never classifies a retired ida host, an ida prefix or a configured value as the door', () => {
    vi.stubEnv('NEUTRAL_DOOR_HOST', 'front-door.localhost:3000');
    vi.stubEnv('VERCEL_URL', 'interdomestik-preview-123.vercel.app');

    for (const host of [
      'ida.localhost:3000',
      'ida.127.0.0.1.nip.io:3000',
      'ida.interdomestik.com',
      'ida.attacker.invalid',
      'front-door.localhost:3000',
      'interdomestik-preview-123.vercel.app',
      'interdomestik.localhost.attacker.invalid',
      'example.test',
    ]) {
      expect(resolveTenantHostContext(host)).toEqual(UNKNOWN);
    }
  });

  it('keeps country and pilot hosts as compatibility alias contexts', () => {
    expect(resolveTenantHostContext('ks.localhost:3000')).toEqual({
      kind: 'compatibility_alias',
      tenantId: 'tenant_ks',
      source: 'country_host_alias',
      defaultBookingTenantId: 'tenant_ks',
      hostAlias: 'ks',
    });
    expect(resolveTenantHostContext('mk.127.0.0.1.nip.io:3000')).toMatchObject({
      kind: 'compatibility_alias',
      tenantId: 'tenant_mk',
    });
    expect(resolveTenantHostContext('pilot.127.0.0.1.nip.io:3000')).toEqual({
      kind: 'compatibility_alias',
      tenantId: 'pilot-mk',
      source: 'country_host_alias',
      defaultBookingTenantId: 'pilot-mk',
      hostAlias: 'pilot',
    });
  });
});
