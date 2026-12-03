import { getAuthBaseURL, getTrustedOrigins } from './auth/utils';
import { defaultFailureMessage } from './safe-action.failure';
import type { ActionError } from './safe-action.types';
import { routeResponse } from './safe-route.http';

const ORIGIN_ONLY = /^https?:\/\/[^/?#@\\\s]+$/u;
const SINGLE_CONTENT_TYPE = /^(?:[^",\\]|"(?:[^"\\]|\\.)*")*$/u;
type WriteMediaType = 'application/json' | 'multipart/form-data';

function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

function httpOrigin(value: string): string | undefined {
  const url = URL.parse(value);
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) return undefined;
  if (url.username || url.password) return undefined;
  return url.origin;
}

export function sessionRouteOrigins(): ReadonlySet<string> {
  const base = getAuthBaseURL();
  const trusted = getTrustedOrigins() ?? [];
  if (typeof base !== 'string') {
    return new Set([...base.allowedHosts.map(host => `https://${host}`), ...trusted]);
  }

  const origins = new Set<string>();
  const baseOrigin = httpOrigin(base);
  if (baseOrigin) origins.add(baseOrigin);
  for (const entry of trusted) {
    const value = withoutTrailingSlashes(entry);
    if (!ORIGIN_ONLY.test(value)) continue;
    const origin = httpOrigin(value);
    if (origin) origins.add(origin);
  }
  return origins;
}

export function sessionWriteOriginRefusal(headers: Headers) {
  const origin = headers.get('Origin');
  if (!origin) return 'missing_origin';
  if (origin === 'null') return 'opaque_origin';
  if (!ORIGIN_ONLY.test(origin)) return 'invalid_origin';
  if (headers.get('Sec-Fetch-Site') !== 'same-origin') return 'fetch_site_not_same_origin';
  return sessionRouteOrigins().has(origin) ? null : 'untrusted_origin';
}

export function requestMediaType(contentType: string | null): string | undefined {
  return contentType?.split(';', 1)[0].trim().toLowerCase();
}

export function requireRouteContentType(
  request: Request,
  expected: WriteMediaType
): Response | null {
  const contentType = request.headers.get('Content-Type');
  if (
    contentType &&
    SINGLE_CONTENT_TYPE.test(contentType) &&
    requestMediaType(contentType) === expected
  ) {
    return null;
  }
  const error: ActionError = {
    success: false,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    error: 'Unsupported media type',
  };
  return Response.json(error, { status: 415, headers: { 'Cache-Control': 'no-store' } });
}

export function guardSessionWrite(
  request: Request,
  route: string,
  mediaType?: WriteMediaType
): Response | null {
  let reason: ReturnType<typeof sessionWriteOriginRefusal>;
  try {
    reason = sessionWriteOriginRefusal(request.headers);
  } catch (error) {
    console.error('[SafeRoute] trusted origin configuration failed', {
      route,
      method: request.method,
      error,
    });
    return routeResponse(route, {
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
      error: defaultFailureMessage('INTERNAL_SERVER_ERROR'),
    });
  }
  if (reason) {
    console.warn('[SafeRoute] origin refused', { route, method: request.method, reason });
    return routeResponse(route, {
      success: false,
      code: 'FORBIDDEN',
      error: defaultFailureMessage('FORBIDDEN'),
    });
  }
  return mediaType ? requireRouteContentType(request, mediaType) : null;
}
