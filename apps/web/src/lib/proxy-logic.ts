import { isE2EDiagnosticsEnabled } from '@/lib/runtime-environment';
import { doorReleaseOf } from '@/lib/tenant/door-host';
import { isDoorMisconfigured, isDoorRequest } from '@/lib/tenant/door-request';
import { resolveDoorAliasRedirect } from '@/lib/tenant/door-redirect';
import { NextRequest, NextResponse } from 'next/server';
import { resolveProtectedRouteGuardResponse } from './proxy-gate';
import { resolveProxyRequestContext } from './proxy-resolve';
import { applyResponseHardening, createSecurityHeaders } from './proxy-secure';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function doorRefusal(status: 405 | 421 | 503): NextResponse {
  const allow = status === 405 ? { Allow: 'GET, HEAD' } : undefined;
  return new NextResponse(null, { status, headers: { ...NO_STORE, ...allow } });
}

// A hosted deployment serves only its door; aliases redirect, every other host is refused.
function isRefusedHostedHost(request: NextRequest): boolean {
  return doorReleaseOf() !== 'local' && !isDoorRequest(request.headers);
}

// Door aliases, an invalid door configuration and foreign hosted hosts end here: before the
// request context or the guard, without cookies, and never cached (no-store, owner 2026-12-19).
function resolveDoorResponse(request: NextRequest): NextResponse | null {
  if (isDoorMisconfigured()) return doorRefusal(503);
  const decision = resolveDoorAliasRedirect({
    url: request.nextUrl,
    method: request.method,
    host: request.headers.get('host'),
    forwardedHost: request.headers.get('x-forwarded-host'),
  });
  if (decision.kind === 'redirect') {
    const response = NextResponse.redirect(decision.location, decision.status);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
  if (decision.kind === 'refuse') return doorRefusal(decision.status);
  return isRefusedHostedHost(request) ? doorRefusal(421) : null;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const securityHeaders = createSecurityHeaders(request);
  const doorResponse = resolveDoorResponse(request);
  if (doorResponse) {
    return applyResponseHardening(doorResponse, request, null, securityHeaders);
  }
  const context = resolveProxyRequestContext(request);

  const guardResponse = await resolveProtectedRouteGuardResponse(request, context);
  if (guardResponse) {
    return applyResponseHardening(guardResponse, request, null, securityHeaders);
  }

  const response = securityHeaders.requestHeaders
    ? NextResponse.next({ request: { headers: securityHeaders.requestHeaders } })
    : NextResponse.next();

  if (isE2EDiagnosticsEnabled()) {
    response.headers.set('x-e2e-tenant', context.tenant ?? 'none');
    response.headers.set('x-e2e-tenant-context', context.tenantContext.kind);
    response.headers.set('x-e2e-host', context.host);
  }

  // No host names a tenant (one entry door), so the proxy never writes a tenant cookie.
  return applyResponseHardening(response, request, null, securityHeaders);
}
