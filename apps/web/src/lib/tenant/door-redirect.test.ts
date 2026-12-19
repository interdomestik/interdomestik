import { describe, expect, it } from 'vitest';

import { resolveDoorAliasRedirect } from './door-redirect';

const PROD = { VERCEL: '1', VERCEL_ENV: 'production' } as const;

function decide(
  url: string,
  options: { method?: string; forwardedHost?: string | null; host?: string } = {},
  env: Readonly<Record<string, string>> = PROD
) {
  const parsed = new URL(url);
  return resolveDoorAliasRedirect(
    {
      url: parsed,
      method: options.method ?? 'GET',
      host: options.host ?? parsed.host,
      forwardedHost: options.forwardedHost ?? null,
    },
    env
  );
}

describe('door alias redirect', () => {
  it('drops only default_booking_tenant_id and keeps the rest of the query', () => {
    const decision = decide(
      'https://ida.interdomestik.com/mk/pricing?default_booking_tenant_id=tenant_ks&plan=family'
    );

    expect(decision).toMatchObject({ kind: 'redirect', status: 308 });
    expect(decision.kind === 'redirect' && decision.location.href).toBe(
      'https://interdomestik.com/mk/pricing?plan=family'
    );
  });

  it('keeps an encoded query byte-for-byte when there is nothing to drop', () => {
    const decision = decide('https://www.interdomestik.com/sq?q=a%20b&r=%2F%2Fevil');

    expect(decision.kind === 'redirect' && decision.location.href).toBe(
      'https://interdomestik.com/sq?q=a%20b&r=%2F%2Fevil'
    );
  });

  it('targets the staging door on a staging deployment', () => {
    const decision = decide(
      'https://www.interdomestik.com/sq',
      {},
      {
        VERCEL: '1',
        VERCEL_ENV: 'preview',
      }
    );

    expect(decision.kind === 'redirect' && decision.location.origin).toBe(
      'https://staging.interdomestik.com'
    );
  });

  it('ignores a request URL whose host differs from the Host header', () => {
    const decision = decide('https://evil.example/sq', { host: 'ida.interdomestik.com' });

    expect(decision.kind === 'redirect' && decision.location.origin).toBe(
      'https://interdomestik.com'
    );
  });

  it('accepts a forwarded host that agrees with the direct host', () => {
    const decision = decide('https://ida.interdomestik.com/sq', {
      forwardedHost: 'IDA.interdomestik.com',
    });

    expect(decision.kind).toBe('redirect');
  });

  it('is not an alias decision for the door, tenant hosts or other hosts', () => {
    for (const url of [
      'https://interdomestik.com/sq',
      'https://ks.interdomestik.com/sq',
      'https://ida.interdomestik.com.evil.test/sq',
      'https://interdomestik-web.vercel.app/sq',
    ]) {
      expect(decide(url)).toEqual({ kind: 'not_alias' });
    }
  });

  it('refuses unsafe methods and an unconfigured or invalid door', () => {
    expect(decide('https://ida.interdomestik.com/sq', { method: 'OPTIONS' })).toEqual({
      kind: 'refuse',
      status: 405,
    });
    expect(decide('http://ida.localhost:3000/sq', {}, {})).toEqual({ kind: 'refuse', status: 421 });
    expect(decide('https://ida.interdomestik.com/sq', {}, { ...PROD, IDA_HOST: 'x' })).toEqual({
      kind: 'refuse',
      status: 421,
    });
  });
});
