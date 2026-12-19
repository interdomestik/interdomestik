import { describe, expect, it } from 'vitest';
import { resolvePublicAdmission, resolvePublicAdmissionTenant } from './public-admission-tenant';

const production = {
  INTERDOMESTIK_DEPLOY_ENV: 'production',
  DEFAULT_PUBLIC_TENANT_ID: 'tenant_mk',
};
const staging = { VERCEL: '1', VERCEL_ENV: 'preview', DEFAULT_PUBLIC_TENANT_ID: 'pilot-mk' };
const development = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://fixture@localhost:5432/test',
  DATABASE_URL_RLS: 'postgres://fixture@localhost:5432/test',
  DEFAULT_PUBLIC_TENANT_ID: 'tenant_al',
};
const localE2E = { ...development, INTERDOMESTIK_LOCAL_E2E: '1', PLAYWRIGHT: '1' };

describe('resolvePublicAdmission', () => {
  const productionDoor = { kind: 'door', tenantId: 'tenant_mk' };
  const stagingDoor = { kind: 'door', tenantId: 'pilot-mk' };
  const localDoor = { kind: 'door', tenantId: 'tenant_al' };
  const kosovo = { kind: 'country', tenantId: 'tenant_ks' };
  const macedonia = { kind: 'country', tenantId: 'tenant_mk' };

  it.each([
    // Host, production, staging, development, local E2E.
    ['interdomestik.com', productionDoor, null, null, null],
    ['ida.interdomestik.com', null, null, null, null],
    ['www.interdomestik.com', null, null, null, null],
    ['interdomestik-web.vercel.app', null, null, null, null],
    ['ida.localhost', null, null, null, null],
    ['ida.127.0.0.1.nip.io', null, null, null, null],
    ['staging.interdomestik.com', null, stagingDoor, null, null],
    ['ks.staging.interdomestik.com', null, kosovo, null, null],
    ['mk.staging.interdomestik.com', null, macedonia, null, null],
    ['interdomestik.127.0.0.1.nip.io', null, null, localDoor, localDoor],
    ['interdomestik.localhost', null, null, localDoor, localDoor],
    ['ks.127.0.0.1.nip.io', null, null, kosovo, kosovo],
    ['mk.127.0.0.1.nip.io', null, null, macedonia, macedonia],
    ['ida.other.example', null, null, null, null],
  ])('resolves exact ingress for %s across release classes', (host, prod, stage, dev, e2e) => {
    const headers = new Headers({ host });
    expect(resolvePublicAdmission(headers, production), 'production').toEqual(prod);
    expect(resolvePublicAdmission(headers, staging), 'staging').toEqual(stage);
    expect(resolvePublicAdmission(headers, development), 'development').toEqual(dev);
    expect(resolvePublicAdmission(headers, localE2E), 'local-e2e').toEqual(e2e);
  });
});

describe('resolvePublicAdmissionTenant', () => {
  it.each([
    [production, 'interdomestik.com', 'tenant_mk'],
    [production, 'ida.interdomestik.com', null],
    [production, 'www.interdomestik.com', null],
    [production, 'ks.interdomestik.com', null],
    [production, 'staging.interdomestik.com', null],
    [production, 'ida.other.example', null],
    [staging, 'staging.interdomestik.com', 'pilot-mk'],
    [staging, 'ks.staging.interdomestik.com', 'tenant_ks'],
    [staging, 'mk.staging.interdomestik.com', 'tenant_mk'],
    [staging, 'ida.interdomestik.com', null],
    [staging, 'interdomestik.com', null],
    [development, 'interdomestik.localhost:3000', 'tenant_al'],
    [development, 'INTERDOMESTIK.127.0.0.1.nip.io:3000', 'tenant_al'],
    [development, 'ida.127.0.0.1.nip.io:3000', null],
    [development, 'ida.localhost:3000', null],
    [development, 'ks.127.0.0.1.nip.io:3270', 'tenant_ks'],
    [development, 'mk.127.0.0.1.nip.io', 'tenant_mk'],
    [development, 'mk.192.168.1.1.nip.io', null],
    [development, 'ks.localhost', null],
    [development, 'localhost', null],
    [development, 'interdomestik.localhost.', null],
    [development, 'http://interdomestik.localhost', null],
    [development, 'interdomestik.localhost, interdomestik.localhost', null],
  ] as const)('uses exact ingress (%#)', (env, host, expected) => {
    expect(resolvePublicAdmissionTenant(new Headers({ host }), env)).toBe(expected);
  });

  it('requires host and exact forwarded authority, case-insensitively', () => {
    const host = 'interdomestik.localhost:3000';
    expect(
      resolvePublicAdmissionTenant(
        new Headers({
          host,
          'x-forwarded-host': 'INTERDOMESTIK.LOCALHOST:3000',
        }),
        development
      )
    ).toBe('tenant_al');
    for (const headers of [
      new Headers({ 'x-forwarded-host': host }),
      new Headers({ host, 'x-forwarded-host': '' }),
      new Headers({ host, 'x-forwarded-host': 'interdomestik.localhost' }),
      new Headers({ host, 'x-forwarded-host': 'interdomestik.localhost:3001' }),
    ])
      expect(resolvePublicAdmissionTenant(headers, development)).toBeNull();
  });

  it.each([undefined, '', 'tenant_unknown', ' tenant_ks '])(
    'rejects door requests for default %s and ignores tenant metadata',
    defaultTenant => {
      expect(
        resolvePublicAdmissionTenant(
          new Headers({
            host: 'interdomestik.com',
            'x-tenant-id': 'tenant_ks',
            cookie: 'tenantId=tenant_ks',
            referer: 'https://interdomestik.com/?tenant=tenant_ks',
          }),
          { ...production, DEFAULT_PUBLIC_TENANT_ID: defaultTenant }
        )
      ).toBeNull();
    }
  );
});
