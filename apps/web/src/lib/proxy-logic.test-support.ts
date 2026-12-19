import { afterEach, beforeEach, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Shared by the proxy auth guard suites; each suite mocks telemetry onto this spy.
export const mockEmitAuthTelemetryEvent = vi.fn();

const ORIGINAL_SECRET = process.env.BETTER_AUTH_SECRET;
const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
const ORIGINAL_VERCEL_ENV = process.env.VERCEL_ENV;
export const mutableEnv = process.env as Record<string, string | undefined>;

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const value of bytes) {
    binary += String.fromCodePoint(value);
  }

  let encoded = btoa(binary).replaceAll('+', '-').replaceAll('/', '_');
  while (encoded.endsWith('=')) {
    encoded = encoded.slice(0, -1);
  }

  return encoded;
}

export async function signSessionToken(token: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode(token));
  return `${token}.${toBase64Url(new Uint8Array(signature))}`;
}

export function makeRequest(
  pathname: string,
  cookieHeader?: string,
  init?: { protocol?: 'http:' | 'https:'; host?: string; headers?: HeadersInit }
): NextRequest {
  const protocol = init?.protocol ?? 'http:';
  const host = init?.host ?? 'interdomestik.localhost:3000';
  const headers = new Headers({ host, ...init?.headers });
  if (cookieHeader) headers.set('cookie', cookieHeader);
  return new NextRequest(`${protocol}//${host}${pathname}`, { headers });
}

export function mockSessionLookup(payload: unknown, status = 200) {
  return vi.spyOn(globalThis, 'fetch').mockResolvedValue(jsonResponse(payload, status));
}

export function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function activeSessionPayload(token: string): unknown {
  return {
    session: {
      id: 's1',
      token,
      expiresAt: new Date(Date.now() + 60_000).toISOString(),
    },
    user: { id: 'u1', role: 'member' },
  };
}

export function expectRedirectToLogin(
  response: Response,
  expectedLocation = 'http://interdomestik.localhost:3000/sq/login'
): void {
  expect(response.status).toBe(307);
  expect(response.headers.get('location')).toBe(expectedLocation);
  expect(response.headers.get('x-auth-guard')).toBe('middleware-redirect');
}

export function expectProtectedRouteTelemetry(params: {
  eventName: 'protected_route_bounce_to_login' | 'session_introspection_throttled';
  reason: 'missing_cookie' | 'invalid_cookie' | 'inactive_session' | 'throttled';
  surface: 'staff' | 'member' | 'admin' | 'agent';
  pathname: string;
  locale?: 'sq' | 'mk';
}): void {
  expect(mockEmitAuthTelemetryEvent).toHaveBeenCalledWith(
    expect.objectContaining({
      eventName: params.eventName,
      reason: params.reason,
      tenant: null,
      locale: params.locale ?? 'sq',
      surface: params.surface,
      pathname: params.pathname,
    })
  );
}

export function expectAllowedProtectedRoute(response: Response): void {
  expect(response.status).toBe(200);
  expect(response.headers.get('x-e2e-tenant')).toBe('none');
  expect(response.headers.get('x-auth-guard')).toBeNull();
}

export function expectBaseSecurityHeaders(response: Response): string {
  const csp = response.headers.get('content-security-policy');

  expect(csp).toContain("default-src 'self'");
  expect(csp).toContain("frame-ancestors 'none'");
  expect(response.headers.get('x-frame-options')).toBe('DENY');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
  expect(response.headers.get('permissions-policy')).toContain('camera=()');
  return csp ?? '';
}

export function expectCompatibleSecurityHeaders(response: Response): void {
  const csp = expectBaseSecurityHeaders(response);

  expect(csp).toContain("script-src 'self' 'unsafe-inline'");
}

export function installProxyGuardHooks(): void {
  beforeEach(() => {
    process.env.BETTER_AUTH_SECRET = 'proxy-guard-test-secret-which-is-long-enough-123456';
    process.env.STAFF_AUTH_TOLERANT_TENANTS = '';
    process.env.INTERDOMESTIK_LOCAL_E2E = '1';
    process.env.INTERDOMESTIK_E2E_DIAGNOSTICS = '1';
    process.env.PLAYWRIGHT = '1';
    mockEmitAuthTelemetryEvent.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    process.env.BETTER_AUTH_SECRET = ORIGINAL_SECRET;
    delete process.env.STAFF_AUTH_TOLERANT_TENANTS;
    delete process.env.INTERDOMESTIK_LOCAL_E2E;
    delete process.env.INTERDOMESTIK_E2E_DIAGNOSTICS;
    delete process.env.PLAYWRIGHT;
    mutableEnv.NODE_ENV = ORIGINAL_NODE_ENV;
    mutableEnv.VERCEL_ENV = ORIGINAL_VERCEL_ENV;
  });
}
