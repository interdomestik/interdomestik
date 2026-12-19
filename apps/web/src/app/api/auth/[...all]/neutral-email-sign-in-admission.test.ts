import { afterEach, describe, expect, it, vi } from 'vitest';

import type { DoorRelease } from '@/lib/tenant/door-host';

import { resolveNeutralEmailSignInHost } from './neutral-email-sign-in-admission';

const RELEASE_ENV: Record<DoorRelease, Record<string, string>> = {
  production: { VERCEL: '1', VERCEL_ENV: 'production' },
  staging: { VERCEL: '1', VERCEL_ENV: 'preview' },
  local: {},
};

// The three-state decision (admitted / rejected candidate / not a candidate) is asserted in
// _core.neutral-email-sign-in-hosts.test.ts alongside its terminal guard behaviour.
function decide(headers: Record<string, string>, release: DoorRelease = 'production') {
  return resolveNeutralEmailSignInHost(new Headers(headers), RELEASE_ENV[release]);
}

function admitted(headers: Record<string, string>, release: DoorRelease = 'production'): boolean {
  return decide(headers, release) === 'admitted';
}

describe('neutral email sign-in host admission', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('admits exactly the apex in production', () => {
    expect(admitted({ host: 'interdomestik.com' })).toBe(true);
    expect(admitted({ host: 'INTERDOMESTIK.COM' })).toBe(true);
    expect(admitted({ host: 'interdomestik.com.' })).toBe(false);
  });

  it.each([
    'www.interdomestik.com',
    'app.interdomestik.com',
    'ida.interdomestik.com',
    'staging.interdomestik.com',
    'interdomestik-web.vercel.app',
    'interdomestik.localhost:3000',
  ])('refuses the retired or foreign neutral host %s in production', host => {
    expect(decide({ host })).toBe('rejected_neutral_candidate');
  });

  it('refuses a configured deployment URL in production (VERCEL_URL is not a door)', () => {
    vi.stubEnv('VERCEL_URL', 'interdomestik-pr-1.vercel.app');
    vi.stubEnv('NEUTRAL_DOOR_HOST', 'interdomestik-pr-1.vercel.app');
    vi.stubEnv('BETTER_AUTH_URL', 'https://www.interdomestik.com');

    expect(admitted({ host: 'interdomestik-pr-1.vercel.app' })).toBe(false);
    expect(admitted({ host: 'www.interdomestik.com' })).toBe(false);
  });

  it('admits only the staging door in staging', () => {
    expect(admitted({ host: 'staging.interdomestik.com' }, 'staging')).toBe(true);
    expect(decide({ host: 'interdomestik.com' }, 'staging')).toBe('rejected_neutral_candidate');
  });

  it.each([
    'interdomestik.localhost:3000',
    'interdomestik.127.0.0.1.nip.io:3000',
    'interdomestik.localhost',
  ])('admits the local door %s with any port', host => {
    expect(admitted({ host }, 'local')).toBe(true);
  });

  it.each(['ida.localhost:3000', 'ida.127.0.0.1.nip.io:3000', 'interdomestik.com'])(
    'refuses %s on a local runtime',
    host => {
      expect(decide({ host }, 'local')).toBe('rejected_neutral_candidate');
    }
  );

  it.each(['interdomestik.com:8443', 'interdomestik.com:443'])(
    'refuses the hosted door with an added port (%s)',
    host => {
      expect(decide({ host })).toBe('rejected_neutral_candidate');
    }
  );

  it.each([
    'ida.anything',
    'ida.evil.example',
    'ida.interdomestik.com.evil.example',
    'idainterdomestik.com',
    'evil.example',
    'interdomestik.com.evil.example',
  ])('refuses the unrecognized or look-alike host %s', host => {
    expect(decide({ host })).toBe('rejected_neutral_candidate');
  });

  it.each([
    'ks.interdomestik.com',
    'mk.interdomestik.com',
    'al.interdomestik.com',
    'pilot.interdomestik.com',
    'ks.localhost:3000',
    'pilot.127.0.0.1.nip.io:3000',
    'ks.staging.interdomestik.com',
  ])('refuses the former tenant host %s as a rejected neutral candidate', host => {
    expect(decide({ host })).toBe('rejected_neutral_candidate');
    expect(decide({ host, 'x-forwarded-host': 'interdomestik.com' })).toBe(
      'rejected_neutral_candidate'
    );
    expect(decide({ host }, 'local')).toBe('rejected_neutral_candidate');
  });

  it('does not admit a request without a direct host header', () => {
    expect(decide({ 'x-forwarded-host': 'interdomestik.com' })).toBe('rejected_neutral_candidate');
    expect(admitted({})).toBe(false);
  });

  it.each([
    'interdomestik.com, evil.example',
    'https://interdomestik.com',
    'interdomestik.com/login',
    'user@interdomestik.com',
    'interdomestik.com\\evil.example',
    'interdomestik.com:0',
    'interdomestik.com:99999',
  ])('refuses the malformed or ambiguous door value %o', host => {
    expect(decide({ host })).toBe('rejected_neutral_candidate');
  });

  it('admits an agreeing forwarded host, including a port-equal local value', () => {
    expect(admitted({ host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com' })).toBe(
      true
    );
    expect(
      admitted(
        {
          host: 'interdomestik.localhost:3000',
          'x-forwarded-host': 'interdomestik.localhost:3000',
        },
        'local'
      )
    ).toBe(true);
  });

  it.each([
    { host: 'interdomestik.com', 'x-forwarded-host': 'ks.interdomestik.com' },
    { host: 'interdomestik.com', 'x-forwarded-host': 'evil.example' },
    { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com:8443' },
    { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com, evil.example' },
    { host: 'interdomestik.com', 'x-forwarded-host': '' },
    { host: 'evil.example', 'x-forwarded-host': 'interdomestik.com' },
  ])('refuses a disagreeing, ambiguous or spoofed forwarded host %o', headers => {
    expect(decide(headers)).toBe('rejected_neutral_candidate');
  });
});
