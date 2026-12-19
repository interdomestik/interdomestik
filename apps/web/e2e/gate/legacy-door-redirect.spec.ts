import http, { type IncomingHttpHeaders } from 'node:http';

import { expect, test } from '@playwright/test';

import { resolvePlaywrightNetwork } from '../../playwright-network';
import { e2eDoorOrigin } from '../fixtures/door-host';
import { routes } from '../routes';

const LOGIN = routes.login('sq');
const MEMBER = routes.member('sq');

// One entry door (owner, 2026-12-19). The retired ida hosts, www and the former tenant hosts are
// aliases: they never serve, they 308 to the configured door with path and query kept and the
// booking hint dropped. Requests go to the loopback server by Host header, so no alias needs a
// name lookup, and the redirect target can only come from configuration.
const LEGACY_ALIAS_HOSTS = [
  'ida.localhost',
  'ida.127.0.0.1.nip.io',
  'ida.interdomestik.com',
  'www.interdomestik.com',
  'ks.127.0.0.1.nip.io',
  'mk.127.0.0.1.nip.io',
  'al.127.0.0.1.nip.io',
  'pilot.127.0.0.1.nip.io',
  'ks.localhost',
  'mk.interdomestik.com',
  'ks.staging.interdomestik.com',
] as const;

type RawResponse = { status: number; headers: IncomingHttpHeaders };

function rawRequest(
  method: string,
  path: string,
  headers: Record<string, string>
): Promise<RawResponse> {
  const { BIND_HOST, PORT } = resolvePlaywrightNetwork();
  return new Promise((resolve, reject) => {
    const request = http.request(
      { host: BIND_HOST, port: PORT, method, path, headers: { ...headers, 'content-length': '0' } },
      response => {
        response.resume();
        response.on('end', () =>
          resolve({ status: response.statusCode ?? 0, headers: response.headers })
        );
      }
    );
    request.on('error', reject);
    request.end();
  });
}

function hostWithPort(host: string, withPort: boolean): string {
  return withPort ? `${host}:${resolvePlaywrightNetwork().PORT}` : host;
}

function expectNoCookie(response: RawResponse) {
  expect(response.headers['set-cookie'] ?? []).toHaveLength(0);
}

test.describe('Legacy door redirect', () => {
  for (const alias of LEGACY_ALIAS_HOSTS) {
    test(`${alias} GET 308s to the door without the booking hint`, async () => {
      const host = hostWithPort(alias, !alias.endsWith('interdomestik.com'));
      const query = new URLSearchParams({ next: MEMBER, default_booking_tenant_id: 'tenant_mk' });
      const response = await rawRequest('GET', `${LOGIN}?${query}`, { host });

      expect(response.status).toBe(308);
      const location = new URL(String(response.headers.location));
      expect(location.origin).toBe(e2eDoorOrigin());
      expect(location.pathname).toBe(LOGIN);
      expect(location.searchParams.get('next')).toBe(MEMBER);
      expect(location.searchParams.has('default_booking_tenant_id')).toBe(false);
      expect(String(response.headers['cache-control'])).toContain('no-store');
      expectNoCookie(response);
    });
  }

  test('HEAD on a legacy ida host also 308s to the door', async () => {
    const response = await rawRequest('HEAD', MEMBER, {
      host: hostWithPort('ida.127.0.0.1.nip.io', true),
    });

    expect(response.status).toBe(308);
    expect(new URL(String(response.headers.location)).origin).toBe(e2eDoorOrigin());
    expectNoCookie(response);
  });

  test('a write on a legacy host is refused without effect', async () => {
    for (const alias of ['ida.127.0.0.1.nip.io', 'ks.127.0.0.1.nip.io']) {
      const response = await rawRequest('POST', LOGIN, { host: hostWithPort(alias, true) });

      expect(response.status).toBe(405);
      expect(response.headers.location).toBeUndefined();
      expectNoCookie(response);
    }
  });

  test('a disagreeing X-Forwarded-Host on a legacy host is refused', async () => {
    const response = await rawRequest('GET', LOGIN, {
      host: hostWithPort('ida.127.0.0.1.nip.io', true),
      'x-forwarded-host': new URL(e2eDoorOrigin()).host,
    });

    expect(response.status).toBe(421);
    expect(response.headers.location).toBeUndefined();
    expectNoCookie(response);
  });

  test('a hostile ida-looking host is not an alias and is never sent to the door', async () => {
    const response = await rawRequest('GET', LOGIN, {
      host: hostWithPort('ida.evil.test', true),
    });

    expect(response.status).not.toBe(308);
    expect(String(response.headers.location ?? '')).not.toContain(e2eDoorOrigin());
  });

  test('the door itself serves without a redirect', async () => {
    const response = await rawRequest('GET', LOGIN, { host: new URL(e2eDoorOrigin()).host });

    expect(response.status).toBe(200);
    expect(response.headers.location).toBeUndefined();
  });
});
