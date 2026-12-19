import { describe, expect, it, vi } from 'vitest';
import { LOCALES } from '@/i18n/locales';

vi.mock('@/i18n/routing', () => ({
  routing: {
    locales: LOCALES,
  },
}));

vi.mock('@/lib/telemetry', async () => {
  const support = await import('./proxy-logic.test-support');
  return {
    emitAuthTelemetryEvent: (...args: unknown[]) => support.mockEmitAuthTelemetryEvent(...args),
  };
});

import { proxy } from './proxy-logic';
import {
  expectCompatibleSecurityHeaders,
  expectRedirectToLogin,
  installProxyGuardHooks,
  jsonResponse,
  makeRequest,
  mockEmitAuthTelemetryEvent,
  mockSessionLookup,
  mutableEnv,
  signSessionToken,
} from './proxy-logic.test-support';

describe('proxy response hardening', () => {
  installProxyGuardHooks();

  it('uses a client-compatible CSP for public static routes', async () => {
    const request = makeRequest('/sq');

    const response = await proxy(request);

    expect(response.status).toBe(200);
    expectCompatibleSecurityHeaders(response);
  });

  it('sets no tenant cookie on the door, where no host names a tenant', async () => {
    const signed = await signSessionToken(
      'token-cookie-hardening',
      process.env.BETTER_AUTH_SECRET as string
    );
    mockSessionLookup({
      session: {
        id: 's1',
        token: 'token-cookie-hardening',
        expiresAt: new Date(Date.now() + 60_000).toISOString(),
      },
      user: { id: 'u1', role: 'member' },
    });
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);
    const setCookie = response.headers.get('set-cookie');

    expect(response.status).toBe(200);
    expect(setCookie).toBeNull();
  });

  it('sets HTTPS-only hardening for HTTPS requests', async () => {
    mutableEnv.NODE_ENV = 'production';
    const request = makeRequest('/sq/pricing', undefined, {
      protocol: 'https:',
    });

    const response = await proxy(request);

    expect(response.headers.get('strict-transport-security')).toBe(
      'max-age=15552000; includeSubDomains'
    );
  });

  it('sets HTTPS-only hardening when the first forwarded proto is https', async () => {
    mutableEnv.NODE_ENV = 'production';
    const request = makeRequest('/sq/pricing', undefined, {
      headers: { 'x-forwarded-proto': 'https, http' },
    });

    const response = await proxy(request);

    expect(response.headers.get('content-security-policy')).toContain('upgrade-insecure-requests');
    expect(response.headers.get('strict-transport-security')).toBe(
      'max-age=15552000; includeSubDomains'
    );
  });

  it('does not emit HTTPS-only headers on local HTTP production builds', async () => {
    mutableEnv.NODE_ENV = 'production';
    const request = makeRequest('/sq/pricing');

    const response = await proxy(request);

    expect(response.headers.get('content-security-policy')).not.toContain(
      'upgrade-insecure-requests'
    );
    expect(response.headers.get('strict-transport-security')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it('applies no host-tenant tolerance retry: no host names a tenant', async () => {
    process.env.STAFF_AUTH_TOLERANT_TENANTS = 'tenant_ks';
    const signed = await signSessionToken(
      'token-flagged',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(jsonResponse({ session: null }));
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(response.headers.get('location')).toBe('http://interdomestik.localhost:3000/sq/login');
  });

  it('falls back to current inactive behavior when the auth secret is absent', async () => {
    process.env.BETTER_AUTH_SECRET = '';
    process.env.STAFF_AUTH_TOLERANT_TENANTS = 'tenant_ks';
    const signed = await signSessionToken(
      'token-no-secret',
      'proxy-guard-test-secret-which-is-long-enough-123456'
    );
    const fetchSpy = mockSessionLookup(null);
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('http://interdomestik.localhost:3000/sq/login');
    expect(mockEmitAuthTelemetryEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventName: 'protected_route_bounce_to_login',
        reason: 'inactive_session',
        tenant: null,
        locale: 'sq',
        surface: 'member',
        pathname: '/sq/member',
      })
    );
  });

  it('redirects repeated tampered-cookie requests instead of caching invalid state', async () => {
    const firstRequest = makeRequest('/sq/member', 'better-auth.session_token=tampered.invalid');
    const secondRequest = makeRequest(
      '/sq/member/claims',
      'better-auth.session_token=tampered.invalid'
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const firstResponse = await proxy(firstRequest);
    const secondResponse = await proxy(secondRequest);

    expectRedirectToLogin(firstResponse);
    expectRedirectToLogin(secondResponse);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
