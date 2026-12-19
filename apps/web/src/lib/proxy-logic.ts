import { isE2EDiagnosticsEnabled } from '@/lib/runtime-environment';
import { readNeutralDoorConfig } from '@/lib/tenant/door-host';
import { resolveDoorAliasRedirect } from '@/lib/tenant/door-redirect';
import { TENANT_COOKIE_NAME } from '@/lib/tenant/tenant-hosts';
import { NextRequest, NextResponse } from 'next/server';
import { resolveProtectedRouteGuardResponse } from './proxy-gate';
import { resolveProxyRequestContext } from './proxy-resolve';
import { applyResponseHardening, createSecurityHeaders } from './proxy-secure';

// Door aliases and an invalid door configuration end here, before the guard and without cookies.
function resolveDoorResponse(request: NextRequest): NextResponse | null {
  if (readNeutralDoorConfig().kind === 'invalid') {
    return new NextResponse(null, { status: 503 });
  }
  const decision = resolveDoorAliasRedirect({
    url: request.nextUrl,
    method: request.method,
    host: request.headers.get('host'),
    forwardedHost: request.headers.get('x-forwarded-host'),
  });
  if (decision.kind === 'redirect')
    return NextResponse.redirect(decision.location, decision.status);
  if (decision.kind === 'refuse') {
    const headers = decision.status === 405 ? { Allow: 'GET, HEAD' } : undefined;
    return new NextResponse(null, { status: decision.status, headers });
  }
  return null;
}

export async function proxy(request: NextRequest): Promise<NextResponse> {
  const context = resolveProxyRequestContext(request);
  const securityHeaders = createSecurityHeaders(request);
  const doorResponse = resolveDoorResponse(request);
  if (doorResponse) {
    return applyResponseHardening(doorResponse, request, null, securityHeaders);
  }

  const guardResponse = await resolveProtectedRouteGuardResponse(request, context);
  if (guardResponse) {
    return applyResponseHardening(guardResponse, request, context.tenant, securityHeaders);
  }

  const response = securityHeaders.requestHeaders
    ? NextResponse.next({ request: { headers: securityHeaders.requestHeaders } })
    : NextResponse.next();

  if (isE2EDiagnosticsEnabled()) {
    response.headers.set('x-e2e-tenant', context.tenant ?? 'none');
    response.headers.set('x-e2e-tenant-context', context.tenantContext.kind);
    response.headers.set('x-e2e-host', context.host);
  }

  // Next.js revalidates the page when the proxy sets a cookie during a server action.
  // The router marks Pages Router data requests even when their pathname becomes /<locale>.
  const skipTenantCookie =
    request.method === 'POST' &&
    request.headers.has('next-action') &&
    !request.headers.has('x-nextjs-data') &&
    context.isLocale &&
    request.nextUrl.pathname === `/${context.locale}` &&
    request.cookies.get(TENANT_COOKIE_NAME)?.value === context.tenant;

  return applyResponseHardening(
    response,
    request,
    skipTenantCookie ? null : context.tenant,
    securityHeaders
  );
}
