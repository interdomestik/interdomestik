import { afterEach, describe, expect, it, vi } from 'vitest';

import { hostedAuthHosts } from '@/lib/auth/deployment-hosts';

import {
  DOOR_HOSTS_BY_RELEASE,
  doorReleaseOf,
  hostedDoorHost,
  isDoorAliasHost,
  isDoorHost,
  isExactDoorHostname,
  readNeutralDoorConfig,
  resolveDoorOrigin,
} from './door-host';

const PRODUCTION = { VERCEL: '1', VERCEL_ENV: 'production' } as const;
const STAGING = { VERCEL: '1', VERCEL_ENV: 'preview' } as const;

describe('door-host', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('names exactly one door per hosted release and keeps it on the auth host list', () => {
    expect([...DOOR_HOSTS_BY_RELEASE.production]).toEqual(['interdomestik.com']);
    expect([...DOOR_HOSTS_BY_RELEASE.staging]).toEqual(['staging.interdomestik.com']);
    expect([...DOOR_HOSTS_BY_RELEASE.local]).toEqual([
      'interdomestik.localhost',
      'interdomestik.127.0.0.1.nip.io',
    ]);
    expect(hostedAuthHosts('production')).toEqual(['interdomestik.com']);
    expect(hostedAuthHosts('staging')).toContain('staging.interdomestik.com');
  });

  it('derives the release from the hosted deployment only', () => {
    expect(doorReleaseOf({})).toBe('local');
    expect(doorReleaseOf({ NODE_ENV: 'production' })).toBe('local');
    expect(doorReleaseOf(PRODUCTION)).toBe('production');
    expect(doorReleaseOf(STAGING)).toBe('staging');
    expect(doorReleaseOf({ VERCEL_URL: 'x.vercel.app' })).toBe('production');
  });

  it('matches exactly: no prefix, suffix, alias or other release', () => {
    expect(isDoorHost('interdomestik.com', 'production')).toBe(true);
    expect(isDoorHost('INTERDOMESTIK.COM', 'production')).toBe(true);
    expect(isDoorHost('interdomestik.com.', 'production')).toBe(false);
    for (const host of [
      'www.interdomestik.com',
      'ida.interdomestik.com',
      'app.interdomestik.com',
      'interdomestik-web.vercel.app',
      'interdomestik.com.attacker.invalid',
      'staging.interdomestik.com',
      null,
    ]) {
      expect(isDoorHost(host, 'production')).toBe(false);
    }
    expect(isDoorHost('interdomestik.com', 'staging')).toBe(false);
    expect(isDoorHost('interdomestik.localhost:3000', 'local')).toBe(true);
    expect(isDoorHost('ida.localhost:3000', 'local')).toBe(false);
    expect(isExactDoorHostname('interdomestik.localhost:3000', 'local')).toBe(false);
    expect(isExactDoorHostname('Interdomestik.com', 'production')).toBe(false);
  });

  it('lists www and the retired ida hosts as aliases only', () => {
    for (const host of [
      'www.interdomestik.com',
      'ida.interdomestik.com',
      'ida.localhost:3000',
      'ida.127.0.0.1.nip.io:3000',
    ]) {
      expect(isDoorAliasHost(host)).toBe(true);
    }
    expect(isDoorAliasHost('ida.attacker.invalid')).toBe(false);
    expect(isDoorAliasHost('interdomestik.com')).toBe(false);
  });

  it('fails closed when only the retired IDA_HOST is set or the two names disagree', () => {
    expect(readNeutralDoorConfig({ IDA_HOST: 'interdomestik.localhost:3000' })).toEqual({
      kind: 'invalid',
      reason: 'legacy_name_only',
    });
    expect(
      readNeutralDoorConfig({
        IDA_HOST: 'ida.localhost:3000',
        NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3000',
      })
    ).toEqual({ kind: 'invalid', reason: 'legacy_name_disagrees' });
    expect(
      readNeutralDoorConfig({
        IDA_HOST: 'interdomestik.localhost:3000',
        NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3000',
      })
    ).toEqual({ kind: 'configured', authority: 'interdomestik.localhost:3000' });
    expect(resolveDoorOrigin({ ...PRODUCTION, IDA_HOST: 'interdomestik.com' })).toBeNull();
  });

  it('accepts only this release door as NEUTRAL_DOOR_HOST', () => {
    expect(readNeutralDoorConfig({})).toEqual({ kind: 'unset' });
    expect(readNeutralDoorConfig({ NEUTRAL_DOOR_HOST: 'ida.localhost:3000' })).toMatchObject({
      reason: 'not_a_door',
    });
    expect(
      readNeutralDoorConfig({ ...PRODUCTION, NEUTRAL_DOOR_HOST: 'interdomestik.com:443' })
    ).toMatchObject({ reason: 'not_a_door' });
    expect(
      readNeutralDoorConfig({ ...PRODUCTION, NEUTRAL_DOOR_HOST: 'www.interdomestik.com' })
    ).toMatchObject({ reason: 'not_a_door' });
    for (const NEUTRAL_DOOR_HOST of [
      'http://interdomestik.localhost:3000',
      'interdomestik.localhost/x',
      'interdomestik.localhost:99999',
    ]) {
      expect(readNeutralDoorConfig({ NEUTRAL_DOOR_HOST })).toEqual({
        kind: 'invalid',
        reason: 'malformed',
      });
    }
  });

  it('resolves the door origin from configuration only', () => {
    expect(resolveDoorOrigin({})).toBeNull();
    expect(resolveDoorOrigin({ NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3271' })).toBe(
      'http://interdomestik.localhost:3271'
    );
    expect(resolveDoorOrigin(PRODUCTION)).toBe('https://interdomestik.com');
    expect(resolveDoorOrigin(STAGING)).toBe('https://staging.interdomestik.com');
    expect(hostedDoorHost({})).toBeNull();
  });
});
