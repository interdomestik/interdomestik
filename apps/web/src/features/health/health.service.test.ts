import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@interdomestik/database/db', () => ({
  assertRlsConnectionRoleReady: vi.fn(async () => undefined),
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        limit: vi.fn(() => Promise.resolve([])),
      })),
    })),
  },
}));

vi.mock('@interdomestik/database/schema/auth', () => ({
  user: {
    id: 'id',
  },
}));

describe('performHealthCheck', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.unstubAllGlobals();
    delete process.env.COMMIT_SHA;
    delete process.env.GITHUB_SHA;
    delete process.env.VERCEL_GIT_COMMIT_SHA;
    delete process.env.SOURCE_COMMIT;
    delete process.env.INTERDOMESTIK_DEPLOY_ENV;
    delete process.env.VERCEL_ENV;
    delete process.env.UPSTASH_REDIS_REST_URL;
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  });

  it('includes build metadata for release provenance checks', async () => {
    process.env.COMMIT_SHA = 'abc123';
    process.env.INTERDOMESTIK_DEPLOY_ENV = 'staging';

    const { performHealthCheck } = await import('./health.service');

    const result = await performHealthCheck();

    expect(result.status).toBe('healthy');
    expect(result.build).toEqual({
      commitSha: 'abc123',
      deployEnv: 'staging',
    });
  });

  it('serves the compiled release identity even when runtime metadata disagrees', async () => {
    vi.doMock('./release-stamp', () => ({
      readReleaseStamp: () => ({
        version: 1,
        commitSha: 'a'.repeat(40),
        environment: 'production',
        origin: 'https://interdomestik.com',
        buildId: 'production-42-1-build',
        configSha256: 'b'.repeat(64),
      }),
    }));
    try {
      process.env.COMMIT_SHA = 'runtime-override';
      process.env.INTERDOMESTIK_DEPLOY_ENV = 'staging';
      const { performHealthCheck } = await import('./health.service');
      const result = await performHealthCheck();
      expect(result.build).toEqual({ commitSha: 'a'.repeat(40), deployEnv: 'production' });
    } finally {
      vi.doUnmock('./release-stamp');
    }
  });

  // The answer no longer says which rule refused, so each rule gets a URL that only it refuses.
  it.each([
    ['protocol and host', 'http://127.0.0.1:6379'],
    ['protocol', 'http://mock.upstash.io'],
    ['credentials', 'https://name:word@mock.upstash.io'],
    ['host', 'https://upstash.io.example.test'],
  ])('rejects unsafe Redis REST URLs without performing fetch: %s', async (_rule, url) => {
    process.env.UPSTASH_REDIS_REST_URL = url;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const { performHealthCheck } = await import('./health.service');

    const result = await performHealthCheck();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.status).toBe('degraded');
    expect(result.services.redis?.status).toBe('unhealthy');
    expect(result.services.redis?.error === 'REDIS_PROBE_FAILED', 'services.redis.error').toBe(
      true
    );
  });
});
