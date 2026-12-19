// @vitest-environment node

import 'next/dist/server/node-environment-baseline';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adapter } from 'next/dist/server/web/adapter';
import { NextRequest } from 'next/server';
import { LOCALES } from '@/i18n/locales';

const mockEmitAuthTelemetryEvent = vi.fn();

vi.mock('@/i18n/routing', () => ({
  routing: {
    locales: LOCALES,
  },
}));

vi.mock('@/lib/telemetry', () => ({
  emitAuthTelemetryEvent: (...args: unknown[]) => mockEmitAuthTelemetryEvent(...args),
}));

import { proxy } from './proxy-logic';

const ORIGINAL_NEUTRAL_DOOR_HOST = process.env.NEUTRAL_DOOR_HOST;
const E2E_ENV_KEYS = ['INTERDOMESTIK_LOCAL_E2E', 'INTERDOMESTIK_E2E_DIAGNOSTICS', 'PLAYWRIGHT'];
let originalE2eEnv: Record<string, string | undefined>;

function restoreIdaHost(): void {
  if (ORIGINAL_NEUTRAL_DOOR_HOST === undefined) {
    delete process.env.NEUTRAL_DOOR_HOST;
    return;
  }

  process.env.NEUTRAL_DOOR_HOST = ORIGINAL_NEUTRAL_DOOR_HOST;
}

function restoreE2eEnv(): void {
  for (const key of E2E_ENV_KEYS) {
    const value = originalE2eEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
}

function makeRequest(
  pathname: string,
  cookieHeader?: string,
  host = 'interdomestik.localhost:3000',
  init?: Pick<RequestInit, 'headers' | 'method'>
) {
  const headers = new Headers(init?.headers);
  headers.set('host', host);
  if (cookieHeader) headers.set('cookie', cookieHeader);
  return new NextRequest(`http://${host}${pathname}`, { ...init, headers });
}

const actionHeaders = { 'next-action': 'test-action' };
const actionPost = { method: 'POST', headers: actionHeaders };
const matchingKsCookie = 'tenantId=tenant_ks';

function runActionThroughAdapter(
  host: string,
  path: string,
  tenant: string,
  proxyPath = path,
  transportHeaders?: Record<string, string>
) {
  return adapter({
    page: '/src/proxy',
    request: {
      url: `http://${host}${path}`,
      method: 'POST',
      signal: new AbortController().signal,
      headers: {
        host,
        cookie: `tenantId=${tenant}`,
        accept: 'text/x-component',
        ...actionHeaders,
        'next-router-state-tree': encodeURIComponent(JSON.stringify(['', {}])),
        ...transportHeaders,
      },
    },
    handler: request => {
      expect(request.nextUrl.pathname).toBe(proxyPath);
      return proxy(request);
    },
  });
}

function expectProxyContext(
  response: Response,
  expected: { tenant: string; context: string; setCookie?: string | null }
): void {
  expect(response.status).toBe(200);
  expect(response.headers.get('x-e2e-tenant')).toBe(expected.tenant);
  expect(response.headers.get('x-e2e-tenant-context')).toBe(expected.context);

  const setCookie = response.headers.get('set-cookie');
  if (expected.setCookie === undefined) return;
  if (expected.setCookie === null) {
    expect(setCookie).toBeNull();
    return;
  }
  expect(setCookie).toEqual(expect.stringContaining(expected.setCookie));
}

describe('proxy door context', () => {
  beforeEach(() => {
    originalE2eEnv = Object.fromEntries(E2E_ENV_KEYS.map(key => [key, process.env[key]]));
    process.env.INTERDOMESTIK_LOCAL_E2E = '1';
    process.env.INTERDOMESTIK_E2E_DIAGNOSTICS = '1';
    process.env.PLAYWRIGHT = '1';
    mockEmitAuthTelemetryEvent.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    restoreE2eEnv();
    restoreIdaHost();
  });

  it('resolves interdomestik.localhost as public no-tenant context without setting a tenant cookie', async () => {
    const response = await proxy(makeRequest('/sq'));

    expectProxyContext(response, { tenant: 'none', context: 'public', setCookie: null });
  });

  it('does not refresh stale tenant cookies on door public requests', async () => {
    const response = await proxy(
      makeRequest('/sq/pricing', 'tenantId=tenant_mk', 'interdomestik.127.0.0.1.nip.io:3000')
    );

    expectProxyContext(response, { tenant: 'none', context: 'public', setCookie: null });
  });

  it('serves the configured local door as public no-tenant context', async () => {
    process.env.NEUTRAL_DOOR_HOST = 'interdomestik.localhost:3000';

    const response = await proxy(makeRequest('/sq', undefined, 'interdomestik.localhost:3000'));

    expectProxyContext(response, { tenant: 'none', context: 'public', setCookie: null });
  });

  it('keeps unknown hosts outside tenant and public cookie handling', async () => {
    const response = await proxy(makeRequest('/sq', undefined, 'example.test'));

    expectProxyContext(response, { tenant: 'none', context: 'unknown', setCookie: null });
  });

  it.each([
    'ks.localhost:3000',
    'mk.localhost:3000',
    'al.localhost:3000',
    'pilot.localhost:3000',
    'ks.127.0.0.1.nip.io:3000',
    'mk.127.0.0.1.nip.io:3000',
  ])('308s the former tenant host %s to the configured door without a cookie', async host => {
    process.env.NEUTRAL_DOOR_HOST = 'interdomestik.localhost:3000';
    const response = await proxy(
      makeRequest(
        '/sq/login?next=%2Fsq&default_booking_tenant_id=tenant_ks',
        'tenantId=tenant_mk',
        host
      )
    );

    expect(response.status).toBe(308);
    expect(response.headers.get('location')).toBe(
      'http://interdomestik.localhost:3000/sq/login?next=%2Fsq'
    );
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-e2e-tenant')).toBeNull();
  });

  it('refuses a homepage action POST on a former tenant host without a cookie', async () => {
    process.env.NEUTRAL_DOOR_HOST = 'interdomestik.localhost:3000';
    const response = await proxy(
      makeRequest('/sq', matchingKsCookie, 'ks.localhost:3000', actionPost)
    );

    expect(response.status).toBe(405);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each([
    ['/sq', '/sq'],
    // Named limit: Next.js normalizes /<locale>.rsc into the same /<locale> request (MODULE.md).
    ['/sq.rsc', '/sq'],
    ['/sq.rsc?probe=1', '/sq'],
    ['/sq/pricing.rsc', '/sq/pricing'],
  ])(
    'keeps hardening and writes no tenant cookie for a door action POST %s through Next.js',
    async (path, proxyPath) => {
      const { response } = await runActionThroughAdapter(
        'interdomestik.localhost:3000',
        path,
        'tenant_ks',
        proxyPath
      );

      expectProxyContext(response, { tenant: 'none', context: 'public', setCookie: null });
      expect(response.headers.get('x-middleware-set-cookie')).toBeNull();
      expect(response.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
      expect(response.headers.get('x-frame-options')).toBe('DENY');
      expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    }
  );
});
