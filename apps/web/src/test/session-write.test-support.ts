import { sessionRouteOrigins } from '@/lib/safe-route.origins';
import { NextRequest } from 'next/server';
import { expect, it, onTestFinished, vi } from 'vitest';

export const MULTIPART = 'multipart/form-data; boundary=fixture';

function trustedOrigin(): string {
  const origin = sessionRouteOrigins().values().next().value;
  if (!origin) throw new Error('The fixture requires a configured session origin');
  return origin;
}

export function sameOriginWriteHeaders(contentType?: string, init?: HeadersInit): Headers {
  const headers = new Headers(init);
  headers.set('Origin', trustedOrigin());
  headers.set('Sec-Fetch-Site', 'same-origin');
  if (contentType) headers.set('Content-Type', contentType);
  return headers;
}

type Boundary = {
  route: string;
  method?: 'POST' | 'DELETE';
  contentType?: string;
  handle: (request: NextRequest) => Promise<Response>;
  effects: readonly unknown[];
  sessionLookupForUntypedBody?: ReturnType<typeof vi.fn>;
};

export function testWriteRefusals({
  route,
  method = 'POST',
  contentType = 'application/json',
  handle,
  effects,
  sessionLookupForUntypedBody,
}: Boundary) {
  it.each([
    ['sibling origin', 'untrusted_origin'],
    ['missing Origin', 'missing_origin'],
    ['null Origin', 'opaque_origin'],
    ['same-site fetch metadata', 'fetch_site_not_same_origin'],
    ['text/plain', null],
    ['conflicting Content-Type values', null],
    ['missing Content-Type with a body', null],
  ] as const)('refuses %s without parsing or write effects', async (input, reason) => {
    onTestFinished(() => {
      vi.unstubAllEnvs();
    });
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL', undefined);
    vi.stubEnv('VERCEL_URL', undefined);
    vi.stubEnv('BETTER_AUTH_URL', 'https://app.example.test');
    vi.stubEnv('BETTER_AUTH_TRUSTED_ORIGINS', undefined);
    vi.stubEnv('INTERDOMESTIK_AUTOMATED', undefined);
    vi.stubEnv('PLAYWRIGHT', undefined);

    const headers = sameOriginWriteHeaders(contentType);
    const origin = trustedOrigin();
    if (input === 'sibling origin') headers.set('Origin', 'https://sibling.example.test');
    if (input === 'missing Origin') headers.delete('Origin');
    if (input === 'null Origin') headers.set('Origin', 'null');
    if (input === 'same-site fetch metadata') headers.set('Sec-Fetch-Site', 'same-site');
    if (input === 'text/plain') headers.set('Content-Type', 'text/plain');
    if (input === 'conflicting Content-Type values') {
      headers.set('Content-Type', `${contentType}; charset=utf-8, text/plain`);
    }
    if (input === 'missing Content-Type with a body') headers.delete('Content-Type');

    const request = new NextRequest(new URL(route, origin), {
      method,
      headers,
      body: new TextEncoder().encode('{}'),
    });
    expect(request.headers.get('Content-Type')).toBe(headers.get('Content-Type'));
    const readers = [
      vi.spyOn(request, 'json'),
      vi.spyOn(request, 'text'),
      vi.spyOn(request, 'formData'),
    ];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const response = await handle(request);
      expect(response.status).toBe(reason ? 403 : 415);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      await expect(response.json()).resolves.toMatchObject({
        success: false,
        code: reason ? 'FORBIDDEN' : 'UNSUPPORTED_MEDIA_TYPE',
      });
      for (const effect of [...readers, ...effects]) expect(effect).not.toHaveBeenCalled();
      if (sessionLookupForUntypedBody) {
        if (input === 'missing Content-Type with a body') {
          expect(sessionLookupForUntypedBody).toHaveBeenCalledTimes(1);
          expect(request.bodyUsed).toBe(true);
          expect(request.body?.locked).toBe(false);
        } else {
          expect(sessionLookupForUntypedBody).not.toHaveBeenCalled();
        }
      }
      if (reason) {
        expect(warn).toHaveBeenCalledExactlyOnceWith('[SafeRoute] origin refused', {
          route,
          method,
          reason,
        });
      }
    } finally {
      warn.mockRestore();
    }
  });
}
