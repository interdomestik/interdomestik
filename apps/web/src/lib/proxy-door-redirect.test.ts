import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { LOCALES } from '@/i18n/locales';

vi.mock('@/i18n/routing', () => ({ routing: { locales: LOCALES } }));
vi.mock('@/lib/telemetry', () => ({ emitAuthTelemetryEvent: vi.fn() }));

import { proxy } from './proxy-logic';

const PROD = { VERCEL: '1', VERCEL_ENV: 'production' } as const;

function stubEnv(env: Readonly<Record<string, string>>): void {
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
}

function makeRequest(
  url: string,
  init: { method?: string; headers?: Record<string, string> } = {}
): NextRequest {
  const host = new URL(url).host;
  return new NextRequest(url, {
    method: init.method ?? 'GET',
    headers: new Headers({ host, ...init.headers }),
  });
}

describe('proxy alias -> door redirect (real proxy entry)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it.each(['https://www.interdomestik.com', 'https://ida.interdomestik.com'])(
    '308s a GET on %s to the apex with path and query, minus the booking tenant',
    async origin => {
      stubEnv(PROD);
      const response = await proxy(
        makeRequest(`${origin}/sq/login?x=1&default_booking_tenant_id=tenant_mk&next=%2Fsq`, {
          headers: { cookie: 'tenantId=tenant_mk; better-auth.session_token=s' },
        })
      );

      expect(response.status).toBe(308);
      expect(response.headers.get('location')).toBe(
        'https://interdomestik.com/sq/login?x=1&next=%2Fsq'
      );
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(response.headers.get('x-auth-guard')).toBeNull();
    }
  );

  it('308s a HEAD on the protected member area before the auth guard', async () => {
    stubEnv(PROD);
    const response = await proxy(
      makeRequest('https://www.interdomestik.com/sq/member', { method: 'HEAD' })
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://interdomestik.com/sq/member');
  });

  it.each(['POST', 'PUT', 'DELETE', 'PATCH'])('refuses %s on an alias without effect', async m => {
    stubEnv(PROD);
    const response = await proxy(
      makeRequest('https://ida.interdomestik.com/sq/login', {
        method: m,
        headers: { 'next-action': 'abc', cookie: 'tenantId=tenant_ks' },
      })
    );

    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD');
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('takes the target only from configuration, never from Host or X-Forwarded-Host', async () => {
    stubEnv({ NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3271' });
    const response = await proxy(makeRequest('http://ida.localhost:3271//evil.test/sq?a=b'));

    expect(response.status).toBe(308);
    const location = new URL(response.headers.get('location') ?? '');
    expect(location.origin).toBe('http://interdomestik.localhost:3271');
    expect(location.pathname).toBe('//evil.test/sq');
    expect(location.search).toBe('?a=b');
  });

  it('refuses an alias whose X-Forwarded-Host disagrees, without redirecting', async () => {
    stubEnv(PROD);
    const response = await proxy(
      makeRequest('https://ida.interdomestik.com/sq/login', {
        headers: { 'x-forwarded-host': 'evil.example' },
      })
    );

    expect(response.status).toBe(421);
    expect(response.headers.get('location')).toBeNull();
  });

  it.each([
    'https://ida.evil.test',
    'https://interdomestik-web.vercel.app',
    'https://interdomestik-pr-1.vercel.app',
    'https://staging.interdomestik.com',
  ])('refuses the non-door host %s on a production deployment (421, no-store)', async origin => {
    stubEnv(PROD);
    const response = await proxy(makeRequest(`${origin}/sq/login`));

    expect(response.status).toBe(421);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses a local alias when no local door is configured', async () => {
    const response = await proxy(makeRequest('http://ida.localhost:3000/sq/login'));

    expect(response.status).toBe(421);
    expect(response.headers.get('location')).toBeNull();
  });

  it.each([
    [{ IDA_HOST: 'ida.localhost:3000' }],
    [{ IDA_HOST: 'ida.localhost:3000', NEUTRAL_DOOR_HOST: 'interdomestik.localhost:3000' }],
  ])('fails closed on every page while the door configuration is invalid: %o', async env => {
    stubEnv(env);
    const response = await proxy(makeRequest('http://interdomestik.localhost:3000/sq'));

    expect(response.status).toBe(503);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each([
    'https://ks.interdomestik.com',
    'https://mk.interdomestik.com',
    'https://al.interdomestik.com',
    'https://pilot.interdomestik.com',
  ])('308s the former tenant host %s to the apex like any alias', async origin => {
    stubEnv(PROD);
    const response = await proxy(
      makeRequest(`${origin}/mk/login?default_booking_tenant_id=tenant_mk`, {
        headers: { cookie: 'tenantId=tenant_mk' },
      })
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe('https://interdomestik.com/mk/login');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each(['https://ks.staging.interdomestik.com', 'https://mk.staging.interdomestik.com'])(
    '308s the former staging tenant host %s to the staging door',
    async origin => {
      stubEnv({ VERCEL: '1', VERCEL_ENV: 'preview' });
      const response = await proxy(makeRequest(`${origin}/sq`));

      expect(response.status).toBe(308);
      expect(response.headers.get('location')).toBe('https://staging.interdomestik.com/sq');
    }
  );

  it('serves the apex door in production without a redirect', async () => {
    stubEnv(PROD);
    const response = await proxy(makeRequest('https://interdomestik.com/sq/login'));

    expect(response.status).toBe(200);
    expect(response.headers.get('location')).toBeNull();
  });

  it('marks every 308 no-store so neither hop of a redirect loop is cached', async () => {
    stubEnv(PROD);
    const response = await proxy(makeRequest('https://www.interdomestik.com/sq/login'));

    expect(response.status).toBe(308);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('refuses an alias whose forwarded host is comma-spliced (421)', async () => {
    stubEnv(PROD);
    const response = await proxy(
      makeRequest('https://www.interdomestik.com/sq', {
        headers: { 'x-forwarded-host': 'www.interdomestik.com, evil.test' },
      })
    );

    expect(response.status).toBe(421);
    expect(response.headers.get('location')).toBeNull();
  });

  it('answers 503, not 500, for a misconfigured hosted deployment without a default tenant', async () => {
    stubEnv({ VERCEL: '1', VERCEL_ENV: 'production', IDA_HOST: 'interdomestik.com' });
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', '');
    const response = await proxy(makeRequest('https://interdomestik.com/sq/member'));

    expect(response.status).toBe(503);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('redirects an alias before the request context, even without a default tenant', async () => {
    stubEnv(PROD);
    vi.stubEnv('DEFAULT_PUBLIC_TENANT_ID', '');
    const response = await proxy(makeRequest('https://ks.interdomestik.com/sq'));

    expect(response.status).toBe(308);
  });
});
