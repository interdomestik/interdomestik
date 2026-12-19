import { describe, expect, it } from 'vitest';

import { parseStrictAuthority } from './door-host';
import { evaluateDoorRequest } from './door-request';

const PROD = { VERCEL: '1', VERCEL_ENV: 'production' } as const;
const LOCAL_3271 = { NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3271' } as const;

function decide(headers: Record<string, string>, env: Record<string, string> = PROD) {
  return evaluateDoorRequest(new Headers(headers), env);
}

describe('one strict door predicate (review round 1)', () => {
  it.each([
    'interdomestik.com, evil.test',
    'https://interdomestik.com',
    'interdomestik.com/sq',
    'user@interdomestik.com',
    'interdomestik.com.',
    '[::1]:3000',
    '::1',
    'interdomestik.com:0',
    'interdomestik.com:99999',
    ' ',
    '',
  ])('parses %o as no host', raw => {
    expect(parseStrictAuthority(raw)).toBeNull();
  });

  it('lower-cases one host[:port]', () => {
    expect(parseStrictAuthority(' Interdomestik.COM:443 ')).toEqual({
      hostname: 'interdomestik.com',
      port: 443,
      authority: 'interdomestik.com:443',
    });
  });

  it('admits the production door with an equal forwarded host', () => {
    expect(decide({ host: 'interdomestik.com' })).toEqual({
      ok: true,
      authority: 'interdomestik.com',
    });
    expect(
      decide({ host: 'interdomestik.com', 'x-forwarded-host': 'INTERDOMESTIK.com' })
    ).toMatchObject({
      ok: true,
    });
  });

  it.each<[Record<string, string>, string]>([
    [{ host: 'interdomestik.com:9999' }, 'not_door'],
    [{ host: 'interdomestik.com:443' }, 'not_door'],
    [{ host: 'interdomestik-web.vercel.app' }, 'not_door'],
    [{ host: 'www.interdomestik.com' }, 'not_door'],
    [{ host: 'ida.evil.test' }, 'not_door'],
    [{ host: 'localhost:3000' }, 'not_door'],
    [{ host: 'interdomestik.localhost:3000' }, 'not_door'],
    [{ host: 'interdomestik.com, evil.test' }, 'malformed_host'],
    [{ 'x-forwarded-host': 'interdomestik.com' }, 'malformed_host'],
    [{ host: 'evil.test', 'x-forwarded-host': 'interdomestik.com' }, 'forwarded_mismatch'],
    [
      { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com, evil.test' },
      'forwarded_mismatch',
    ],
    [{ host: 'interdomestik.com', 'x-forwarded-host': '' }, 'forwarded_mismatch'],
    [
      { host: 'interdomestik.com', 'x-forwarded-host': 'interdomestik.com:443' },
      'forwarded_mismatch',
    ],
  ])('refuses %o in production (%s)', (headers, reason) => {
    expect(decide(headers)).toEqual({ ok: false, reason });
  });

  it('admits only the configured local door port', () => {
    expect(decide({ host: 'interdomestik.localhost:3271' }, LOCAL_3271)).toMatchObject({
      ok: true,
    });
    for (const host of [
      'interdomestik.localhost:3000',
      'interdomestik.localhost',
      'interdomestik.127.0.0.1.nip.io:3271',
      '127.0.0.1.nip.io:3271',
      'localhost:3271',
    ]) {
      expect(decide({ host }, LOCAL_3271)).toEqual({ ok: false, reason: 'not_door' });
    }
  });

  it('refuses everything while the door configuration is invalid', () => {
    expect(
      decide({ host: 'interdomestik.com' }, { ...PROD, IDA_HOST: 'interdomestik.com' })
    ).toEqual({
      ok: false,
      reason: 'misconfigured',
    });
    expect(
      decide(
        { host: 'interdomestik.localhost:3000' },
        { NEUTRAL_DOOR_HOST: 'https://interdomestik.localhost:3000' }
      )
    ).toEqual({ ok: false, reason: 'misconfigured' });
  });
});
