// @vitest-environment node

import { createHmac, randomBytes } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';

vi.mock('@/i18n/routing', () => ({ routing: { locales: LOCALES } }));
vi.mock('@/lib/telemetry', () => ({ emitAuthTelemetryEvent: vi.fn() }));

import { proxy } from './proxy-logic';

const SECRET = randomBytes(32).toString('hex');
const KS_HOST = 'ks.localhost:3000';
const matchingKsCookie = 'tenantId=tenant_ks';
const actionPost = { method: 'POST', headers: { 'next-action': 'test-action' } };

function request(
  path: string,
  cookie?: string,
  host = KS_HOST,
  init?: Pick<RequestInit, 'headers' | 'method'>
) {
  const headers = new Headers(init?.headers);
  headers.set('host', host);
  if (cookie) headers.set('cookie', cookie);
  return new NextRequest(`http://${host}${path}`, { ...init, headers });
}

function expectSecurityHeaders(response: Response): void {
  const csp = response.headers.get('content-security-policy');
  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  expect(response.headers.get('permissions-policy')).toContain('camera=()');
}

/** The matrix of single requests is in proxy-front-door.test.ts. */
describe('tenant cookie on server actions', () => {
  beforeEach(() => {
    vi.stubEnv('BETTER_AUTH_SECRET', SECRET);
    vi.stubEnv('STAFF_AUTH_TOLERANT_TENANTS', '');
    vi.stubEnv('INTERDOMESTIK_LOCAL_E2E', '1');
    vi.stubEnv('INTERDOMESTIK_E2E_DIAGNOSTICS', '1');
    vi.stubEnv('PLAYWRIGHT', '1');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it.each(['/sq/pricing', '/sq'])(
    'renews the 30-day expiry on an ordinary load of %s',
    async path => {
      const setCookie = (await proxy(request(path, matchingKsCookie))).headers.get('set-cookie');
      expect(setCookie).toContain('tenantId=tenant_ks;');
      expect(setCookie).toContain('Max-Age=2592000');
    }
  );

  it('corrects a cookie that is valid for another host', async () => {
    const response = await proxy(
      request('/mk/pricing', matchingKsCookie, 'mk.localhost:3000', actionPost)
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('x-e2e-tenant')).toBe('tenant_mk');
    expect(response.headers.get('x-e2e-tenant-context')).toBe('compatibility_alias');
    expect(response.headers.get('set-cookie')).toContain('tenantId=tenant_mk');
  });

  it.each([
    ['ida.localhost:3000', 'public'],
    ['example.test', 'unknown'],
  ])('never writes a tenant cookie for an action on %s', async (host, context) => {
    const response = await proxy(request('/sq/pricing', matchingKsCookie, host, actionPost));
    expect(response.status).toBe(200);
    expect(response.headers.get('x-e2e-tenant')).toBe('none');
    expect(response.headers.get('x-e2e-tenant-context')).toBe(context);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('omits the cookie headers and changes no other response header', async () => {
    const headersFor = async (cookie?: string) =>
      Object.fromEntries(
        (await proxy(request('/sq/pricing', cookie, KS_HOST, actionPost))).headers
      );
    const written = await headersFor();
    const omitted = await headersFor(matchingKsCookie);

    expect(written['set-cookie']).toContain(matchingKsCookie);
    delete written['set-cookie'];
    delete written['x-middleware-set-cookie'];
    expect(omitted).toEqual(written);
  });

  it('omits an identical cookie on a protected action that passes the guard', async () => {
    const token = 'token-action-identical';
    const signature = createHmac('sha256', SECRET).update(token).digest('base64url');
    const expiresAt = new Date(Date.now() + 60_000).toISOString();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        session: { id: 's1', token, expiresAt },
        user: { id: 'u1', role: 'member' },
      })
    );
    const cookie = `better-auth.session_token=${token}.${signature}; ${matchingKsCookie}`;
    const response = await proxy(request('/sq/staff/claims/1', cookie, KS_HOST, actionPost));

    expect(globalThis.fetch).toHaveBeenCalled();
    expect(response.status).toBe(200);
    expect(response.headers.get('x-e2e-tenant')).toBe('tenant_ks');
    expect(response.headers.get('x-auth-guard')).toBeNull();
    expectSecurityHeaders(response);
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('still sends an action without a session to login', async () => {
    const response = await proxy(
      request('/sq/staff/claims/1', matchingKsCookie, KS_HOST, actionPost)
    );
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`http://${KS_HOST}/sq/login`);
    expect(response.headers.get('x-auth-guard')).toBe('middleware-redirect');
    expectSecurityHeaders(response);
  });
});
