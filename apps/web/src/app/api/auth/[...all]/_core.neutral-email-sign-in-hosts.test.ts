import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { evaluateEmailSignInTenantGuard } from './_core';
import {
  resolveNeutralEmailSignInHost,
  type NeutralSignInHostDecision,
} from './neutral-email-sign-in-admission';
import type { DoorRelease } from '@/lib/tenant/door-host';
import {
  clearAmbientEnv,
  CREDENTIALS,
  MATCHING_TENANT_COOKIE,
  MISSING_CONTEXT_DENIAL,
  restoreManagedEnv,
  setProductionBuildEnv,
  SIGN_IN_URL,
  snapshotManagedEnv,
  type AccountTenantId,
} from './_core.neutral-email-sign-in.fixtures';

const RELEASE_ENV: Record<DoorRelease, Record<string, string>> = {
  production: { VERCEL: '1', VERCEL_ENV: 'production' },
  staging: { VERCEL: '1', VERCEL_ENV: 'preview' },
  local: {},
};

const originalEnv = new Map<string, string | undefined>();

beforeEach(() => {
  snapshotManagedEnv(originalEnv);
  clearAmbientEnv();
});

afterEach(() => restoreManagedEnv(originalEnv));

function decision(
  headers: Record<string, string>,
  release: DoorRelease = 'production'
): NeutralSignInHostDecision {
  return resolveNeutralEmailSignInHost(new Headers(headers), RELEASE_ENV[release]);
}

function admitted(headers: Record<string, string>, release: DoorRelease = 'production'): boolean {
  return decision(headers, release) === 'admitted';
}

function guard(args: { headers: Record<string, string>; accountTenantId: AccountTenantId }) {
  const lookupUserTenantByEmail = vi.fn(async () => args.accountTenantId);
  const result = evaluateEmailSignInTenantGuard({
    url: SIGN_IN_URL,
    headers: new Headers(args.headers),
    body: CREDENTIALS,
    lookupUserTenantByEmail,
  });

  return { result, lookupUserTenantByEmail };
}

describe('neutral single-entry sign-in host rejection', () => {
  it.each<{ name: string; headers: Record<string, string> }>([
    { name: 'an unknown host', headers: { host: 'evil.example' } },
    { name: 'a look-alike host', headers: { host: 'www.interdomestik.com.evil.example' } },
  ])('refuses $name with no tenant fallback', async ({ headers }) => {
    setProductionBuildEnv();

    const { result, lookupUserTenantByEmail } = guard({ headers, accountTenantId: 'tenant_mk' });

    await expect(result).resolves.toEqual(MISSING_CONTEXT_DENIAL);
    expect(lookupUserTenantByEmail).not.toHaveBeenCalled();
  });

  // Each of these is recognizable as a neutral-entry candidate but is not an exact admitted entry,
  // so the decision is terminal. The account tenant deliberately matches the cookie here: a
  // fall-through to the loose legacy host resolver would authenticate the request.
  it.each<{ name: string; headers: Record<string, string> }>([
    {
      name: 'a canonical host with an added port',
      headers: { host: 'www.interdomestik.com:8443' },
    },
    {
      name: 'a spoofed forwarded host',
      headers: { host: 'evil.example', 'x-forwarded-host': 'www.interdomestik.com' },
    },
    {
      name: 'an ambiguous forwarded host',
      headers: { host: 'www.interdomestik.com', 'x-forwarded-host': 'evil.example' },
    },
    { name: 'a comma-joined host value', headers: { host: 'www.interdomestik.com, evil.example' } },
    {
      name: 'a comma-joined forwarded host on an admitted direct host',
      headers: {
        host: 'ida.interdomestik.com',
        'x-forwarded-host': 'ida.interdomestik.com, evil.example',
      },
    },
    { name: 'a missing direct host', headers: { 'x-forwarded-host': 'www.interdomestik.com' } },
    { name: 'the retired local ida door', headers: { host: 'ida.localhost:3000' } },
    { name: 'the production apex on a local runtime', headers: { host: 'interdomestik.com' } },
    { name: 'a scheme-wrapped canonical host', headers: { host: 'https://www.interdomestik.com' } },
    { name: 'a userinfo-prefixed canonical host', headers: { host: 'user@www.interdomestik.com' } },
  ])(
    'terminates $name instead of falling through to a matching tenant cookie',
    async ({ headers }) => {
      const { result, lookupUserTenantByEmail } = guard({
        headers: { cookie: MATCHING_TENANT_COOKIE, ...headers },
        accountTenantId: 'tenant_mk',
      });

      await expect(result).resolves.toEqual(MISSING_CONTEXT_DENIAL);
      expect(lookupUserTenantByEmail).not.toHaveBeenCalled();
    }
  );

  it('terminates a rejected neutral candidate carrying a matching explicit hint', async () => {
    const { result, lookupUserTenantByEmail } = guard({
      headers: { host: 'ida.interdomestik.com', 'x-tenant-id': 'tenant_mk' },
      accountTenantId: 'tenant_mk',
    });

    await expect(result).resolves.toEqual(MISSING_CONTEXT_DENIAL);
    expect(lookupUserTenantByEmail).not.toHaveBeenCalled();
  });

  it.each(['localhost:3000', '127.0.0.1:3000', 'interdomestik-web.vercel.app', 'ida.evil.test'])(
    'refuses %s even with a matching tenant cookie: no legacy fallback',
    async host => {
      const { result, lookupUserTenantByEmail } = guard({
        headers: { host, cookie: MATCHING_TENANT_COOKIE },
        accountTenantId: 'tenant_mk',
      });

      await expect(result).resolves.toEqual(MISSING_CONTEXT_DENIAL);
      expect(lookupUserTenantByEmail).not.toHaveBeenCalled();
    }
  );
});

// The guard behaviour above rests on this three-state host decision. Candidate recognition consults
// the loose shared front-door helper, which reads ambient configured hosts directly; the suite-level
// env lifecycle clears them so each decision is deterministic.
describe('neutral email sign-in host decision', () => {
  it.each<Record<string, string>>([
    { host: 'interdomestik.com' },
    { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com' },
  ])('reports the exact production door %o as admitted', headers => {
    expect(decision(headers)).toBe('admitted');
  });

  it.each(['interdomestik.localhost:3000', 'interdomestik.127.0.0.1.nip.io:3000'])(
    'reports the local door %s as admitted on a local runtime',
    host => {
      expect(decision({ host }, 'local')).toBe('admitted');
    }
  );

  it.each<{ name: string; headers: Record<string, string> }>([
    { name: 'the www alias', headers: { host: 'www.interdomestik.com' } },
    { name: 'the retired app host', headers: { host: 'app.interdomestik.com' } },
    { name: 'the retired ida door', headers: { host: 'ida.interdomestik.com' } },
    { name: 'the staging door', headers: { host: 'staging.interdomestik.com' } },
    { name: 'the vercel.app name', headers: { host: 'interdomestik-web.vercel.app' } },
    { name: 'the local door', headers: { host: 'interdomestik.localhost:3000' } },
    { name: 'the door with an added port', headers: { host: 'interdomestik.com:8443' } },
    { name: 'a comma-spliced door', headers: { host: 'interdomestik.com, evil.example' } },
    { name: 'a scheme-wrapped door', headers: { host: 'https://interdomestik.com' } },
    { name: 'a path-suffixed door', headers: { host: 'interdomestik.com/login' } },
    { name: 'a userinfo-prefixed door', headers: { host: 'user@interdomestik.com' } },
    { name: 'a backslash-spliced door', headers: { host: 'interdomestik.com\\evil.example' } },
    {
      name: 'a disagreeing forwarded host',
      headers: { host: 'interdomestik.com', 'x-forwarded-host': 'evil.example' },
    },
    {
      name: 'a comma-joined forwarded host on the door',
      headers: { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com, evil.example' },
    },
    {
      name: 'an empty forwarded host',
      headers: { host: 'interdomestik.com', 'x-forwarded-host': '' },
    },
    {
      name: 'a missing direct host behind a forwarded door claim',
      headers: { 'x-forwarded-host': 'interdomestik.com' },
    },
    {
      name: 'a spoofed forwarded door claim on an unknown direct host',
      headers: { host: 'evil.example', 'x-forwarded-host': 'interdomestik.com' },
    },
    { name: 'a former tenant host', headers: { host: 'ks.interdomestik.com' } },
    { name: 'a local former tenant host', headers: { host: 'mk.localhost:3000' } },
    { name: 'a former pilot host', headers: { host: 'pilot.127.0.0.1.nip.io:3000' } },
    {
      name: 'a former tenant host behind a forwarded door claim',
      headers: { host: 'ks.localhost:3000', 'x-forwarded-host': 'interdomestik.com' },
    },
  ])('reports $name as a rejected neutral candidate in production', ({ headers }) => {
    expect(decision(headers)).toBe('rejected_neutral_candidate');
    expect(admitted(headers)).toBe(false);
  });

  it.each<{ name: string; headers: Record<string, string> }>([
    { name: 'a loopback host', headers: { host: 'localhost:3000' } },
    { name: 'a loopback IP host', headers: { host: '127.0.0.1:3000' } },
    { name: 'an unrelated unknown host', headers: { host: 'evil.example' } },
    { name: 'a hostile ida.* host', headers: { host: 'ida.evil.example' } },
    { name: 'a door look-alike suffix host', headers: { host: 'interdomestik.com.evil.example' } },
    { name: 'a look-alike without a separator', headers: { host: 'idainterdomestik.com' } },
    { name: 'a request without any host headers', headers: {} },
  ])('refuses $name: no sign-in entry off the door', ({ headers }) => {
    expect(decision(headers)).toBe('rejected_neutral_candidate');
    expect(admitted(headers)).toBe(false);
  });
});
