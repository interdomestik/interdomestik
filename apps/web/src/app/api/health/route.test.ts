import { assertRlsConnectionRoleReady } from '@interdomestik/database/db';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readReleaseStamp } from '@/features/health/release-stamp';
import { observeDeployedRuntimeAuthority } from '@/features/health/runtime-attestation';
import { GET, POST } from './route';

const getSession = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/database/db', () => ({
  assertRlsConnectionRoleReady: vi.fn(),
  db: { select: () => ({ from: () => ({ limit: () => Promise.resolve([]) }) }) },
}));
vi.mock('@interdomestik/database/schema/auth', () => ({ user: { id: 'id' } }));
vi.mock('@/features/health/release-stamp', () => ({ readReleaseStamp: vi.fn() }));
vi.mock('@/features/health/runtime-attestation', () => ({
  observeDeployedRuntimeAuthority: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession } } }));

const HOST = 'l75-283be7-db.invalid';
const ROLE = 'l75_283be7_runtime_role';
const TOKEN = 'l75-283be7-test-token';
const SENTINELS = [HOST, ROLE, TOKEN];
const probeError = () => new Error(`Host ${HOST}, role ${ROLE}, token ${TOKEN}`);
const HEALTH_URL = 'http://localhost/api/health';
const CHALLENGE = JSON.stringify({ challenge: 'a'.repeat(43) });
const headers = { 'x-health-test': SENTINELS.join(' ') };
const fetchRedis = vi.fn();

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(readReleaseStamp).mockReturnValue(null);
  vi.stubEnv('COMMIT_SHA', 'abc123');
  vi.stubEnv('INTERDOMESTIK_DEPLOY_ENV', 'staging');
  vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://l75-283be7.upstash.io');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', TOKEN);
  fetchRedis.mockResolvedValue(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', fetchRedis);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

async function expectPublicResponse(response: Response, status: number, expectedBody: object) {
  const body = await response.text();
  const headerText = JSON.stringify(Array.from(response.headers).flat());
  const responseFields = { body, headers: headerText };
  const exposedFields = Object.entries(responseFields)
    .filter(([, text]) => SENTINELS.some(value => text.includes(value)))
    .map(([field]) => field);
  expect(exposedFields).toEqual([]);
  expect(response.status).toBe(status);
  expect(
    response.headers.get('cache-control') === 'no-cache, no-store, must-revalidate',
    'cache-control'
  ).toBe(true);
  expect(response.headers.get('pragma') === 'no-cache', 'pragma').toBe(true);
  expect(response.headers.get('expires') === '0', 'expires').toBe(true);
  try {
    expect(JSON.parse(body)).toStrictEqual(expectedBody);
  } catch {
    throw new Error('body');
  }
}

const healthy = { status: 'healthy', lastCheck: expect.any(String) };
const healthyProbe = { ...healthy, responseTime: expect.any(Number) };
const databaseFailure = {
  status: 'unhealthy',
  lastCheck: expect.any(String),
  error: 'DATABASE_PROBE_FAILED',
};
const redisFailure = { ...databaseFailure, error: 'REDIS_PROBE_FAILED' };

describe('GET /api/health', () => {
  it.each([
    ['healthy', 200, healthyProbe, healthyProbe],
    ['unhealthy', 503, databaseFailure, healthyProbe],
    ['degraded', 503, healthyProbe, redisFailure],
  ])(
    'returns the %s response without probe details',
    async (status, httpStatus, database, redis) => {
      if (status === 'unhealthy') {
        vi.mocked(assertRlsConnectionRoleReady).mockRejectedValueOnce(probeError());
      }
      if (status === 'degraded') {
        fetchRedis.mockRejectedValueOnce(probeError());
      }

      const response = await GET(new NextRequest(HEALTH_URL, { headers }));
      await expectPublicResponse(response, httpStatus, {
        status,
        timestamp: expect.any(String),
        build: { commitSha: 'abc123', deployEnv: 'staging' },
        services: { database, redis, email: healthy, push: healthy, ai: healthy },
        metrics: {
          uptime: expect.any(Number),
          memoryUsage: {
            rss: expect.any(Number),
            heapTotal: expect.any(Number),
            heapUsed: expect.any(Number),
            external: expect.any(Number),
            arrayBuffers: expect.any(Number),
          },
          cpuUsage: { user: expect.any(Number), system: expect.any(Number) },
        },
      });
    }
  );

  it('returns a fixed error when the aggregate probe throws', async () => {
    vi.mocked(readReleaseStamp).mockImplementationOnce(() => {
      throw probeError();
    });

    const response = await GET(new NextRequest(HEALTH_URL, { headers }));
    await expectPublicResponse(response, 503, {
      status: 'unhealthy',
      timestamp: expect.any(String),
      error: 'HEALTH_PROBE_FAILED',
    });
  });
});

describe('POST /api/health', () => {
  it.each([
    ['missing session', CHALLENGE, 401, 'UNAUTHENTICATED'],
    ['session lookup failure', CHALLENGE, 401, 'UNAUTHENTICATED'],
    ['forbidden role', CHALLENGE, 403, 'FORBIDDEN'],
    [
      'invalid challenge',
      JSON.stringify({ challenge: SENTINELS.join(' ') }),
      400,
      'INVALID_CHALLENGE',
    ],
    [
      'oversized body',
      JSON.stringify({ challenge: SENTINELS.join(' ').repeat(5) }),
      413,
      'BODY_TOO_LARGE',
    ],
    ['observation failure', CHALLENGE, 503, 'OBSERVATION_FAILED'],
  ])(
    'refuses %s without exposing input or dependency errors',
    async (name, body, status, error) => {
      if (name === 'session lookup failure') {
        getSession.mockRejectedValueOnce(probeError());
      } else {
        const role = name === 'forbidden role' ? ROLE : 'super_admin';
        getSession.mockResolvedValueOnce(name === 'missing session' ? null : { user: { role } });
      }
      const observe = vi.mocked(observeDeployedRuntimeAuthority);
      observe.mockRejectedValueOnce(probeError());

      const response = await POST(new NextRequest(HEALTH_URL, { method: 'POST', headers, body }));
      await expectPublicResponse(response, status, { error });
      expect(observe).toHaveBeenCalledTimes(status === 503 ? 1 : 0);
    }
  );
});
