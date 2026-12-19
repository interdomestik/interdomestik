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
  activeSessionPayload,
  expectAllowedProtectedRoute,
  expectCompatibleSecurityHeaders,
  expectProtectedRouteTelemetry,
  expectRedirectToLogin,
  installProxyGuardHooks,
  makeRequest,
  mockEmitAuthTelemetryEvent,
  mockSessionLookup,
  signSessionToken,
} from './proxy-logic.test-support';

describe('proxy auth guard hardening', () => {
  installProxyGuardHooks();

  it.each([
    {
      pathname: '/sq/member',
      surface: 'member' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/sq/agent',
      surface: 'agent' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/sq/staff',
      surface: 'staff' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/sq/admin',
      surface: 'admin' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/mk/admin',
      surface: 'admin' as const,
      host: 'interdomestik.localhost:3000',
      expectedLocation: 'http://interdomestik.localhost:3000/mk/login',
      locale: 'mk' as const,
    },
    {
      pathname: '/member',
      surface: 'member' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/agent',
      surface: 'agent' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/staff',
      surface: 'staff' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
    {
      pathname: '/admin',
      surface: 'admin' as const,
      expectedLocation: 'http://interdomestik.localhost:3000/sq/login',
    },
  ])(
    'emits bounce telemetry when protected route $pathname has no session cookie',
    async ({ pathname, surface, host, expectedLocation, locale }) => {
      const request = makeRequest(pathname, undefined, { host });

      const response = await proxy(request);

      expectRedirectToLogin(response, expectedLocation);
      expectCompatibleSecurityHeaders(response);
      expectProtectedRouteTelemetry({
        eventName: 'protected_route_bounce_to_login',
        reason: 'missing_cookie',
        surface,
        pathname,
        locale,
      });
    }
  );

  it('redirects protected routes when session cookie signature is invalid', async () => {
    const request = makeRequest('/sq/member', 'better-auth.session_token=tampered.invalid');

    const response = await proxy(request);

    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'invalid_cookie',
      surface: 'member',
      pathname: '/sq/member',
    });
  });

  it('redirects when signed cookie exists but session introspection returns null', async () => {
    const signed = await signSessionToken('token-abc', process.env.BETTER_AUTH_SECRET as string);
    const fetchSpy = mockSessionLookup(null);
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'inactive_session',
      surface: 'member',
      pathname: '/sq/member',
    });
  });

  it('redirects protected routes when session introspection returns a transient non-ok response', async () => {
    const signed = await signSessionToken(
      'token-transient',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = mockSessionLookup({ error: 'temporary upstream failure' }, 503);
    const request = makeRequest(
      '/sq/staff/claims/golden_ks_a_claim_17',
      `better-auth.session_token=${signed}`
    );

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'session_introspection_throttled',
      reason: 'throttled',
      surface: 'staff',
      pathname: '/sq/staff/claims/golden_ks_a_claim_17',
    });
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'inactive_session',
      surface: 'staff',
      pathname: '/sq/staff/claims/golden_ks_a_claim_17',
    });
  });

  it('redirects protected routes when session introspection returns an auth client error', async () => {
    const signed = await signSessionToken(
      'token-auth-error',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = mockSessionLookup({ error: 'session expired' }, 401);
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'inactive_session',
      surface: 'member',
      pathname: '/sq/member',
    });
  });

  it('redirects protected routes when session introspection returns a rate-limit client error', async () => {
    const signed = await signSessionToken(
      'token-rate-limit',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = mockSessionLookup({ error: 'too many requests' }, 429);
    const request = makeRequest('/sq/member/documents', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'session_introspection_throttled',
      reason: 'throttled',
      surface: 'member',
      pathname: '/sq/member/documents',
    });
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'inactive_session',
      surface: 'member',
      pathname: '/sq/member/documents',
    });
  });

  it('redirects protected routes when session introspection throws a transient transport error', async () => {
    const signed = await signSessionToken(
      'token-network',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'));
    const request = makeRequest('/sq/member/documents', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectRedirectToLogin(response);
    expectProtectedRouteTelemetry({
      eventName: 'session_introspection_throttled',
      reason: 'throttled',
      surface: 'member',
      pathname: '/sq/member/documents',
    });
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'inactive_session',
      surface: 'member',
      pathname: '/sq/member/documents',
    });
  });

  it('allows protected routes only when signed cookie and introspected session are valid', async () => {
    const signed = await signSessionToken('token-xyz', process.env.BETTER_AUTH_SECRET as string);
    const fetchSpy = mockSessionLookup(activeSessionPayload('token-xyz'));
    const request = makeRequest('/sq/member', `better-auth.session_token=${signed}`);

    const response = await proxy(request);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectAllowedProtectedRoute(response);
    expectCompatibleSecurityHeaders(response);
    expect(mockEmitAuthTelemetryEvent).not.toHaveBeenCalled();
  });

  it('reuses a recent active session introspection result for the same protected session', async () => {
    const signed = await signSessionToken(
      'token-active-cache',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = mockSessionLookup(activeSessionPayload('token-active-cache'));
    const firstRequest = makeRequest('/sq/member', `better-auth.session_token=${signed}`);
    const secondRequest = makeRequest('/sq/member/claims', `better-auth.session_token=${signed}`);

    const firstResponse = await proxy(firstRequest);
    const secondResponse = await proxy(secondRequest);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectAllowedProtectedRoute(firstResponse);
    expectAllowedProtectedRoute(secondResponse);
    expectCompatibleSecurityHeaders(firstResponse);
    expectCompatibleSecurityHeaders(secondResponse);
    expect(mockEmitAuthTelemetryEvent).not.toHaveBeenCalled();
  });

  it('does not let the active-session cache bypass invalid cookie validation', async () => {
    const validSigned = await signSessionToken(
      'token-cache-scope',
      process.env.BETTER_AUTH_SECRET as string
    );
    const fetchSpy = mockSessionLookup(activeSessionPayload('token-cache-scope'));
    const allowedRequest = makeRequest('/sq/member', `better-auth.session_token=${validSigned}`);
    const invalidRequest = makeRequest('/sq/member', 'better-auth.session_token=tampered.invalid');

    const allowedResponse = await proxy(allowedRequest);
    const invalidResponse = await proxy(invalidRequest);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expectAllowedProtectedRoute(allowedResponse);
    expectRedirectToLogin(invalidResponse);
    expectProtectedRouteTelemetry({
      eventName: 'protected_route_bounce_to_login',
      reason: 'invalid_cookie',
      surface: 'member',
      pathname: '/sq/member',
    });
  });
});
