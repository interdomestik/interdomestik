import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

// The real cron admission; only the scheduler and the limiter are replaced.
const mocks = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('./_core', async load => ({
  ...(await load<typeof import('./_core')>()),
  runCrmForecastSnapshotSchedulerCore: mocks.run,
}));

const request = (authorization: string) =>
  new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots', {
    headers: { authorization },
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CRON_SECRET', 'synthetic-cron');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('refuses a wrong bearer before any scheduler work', async () => {
  const response = await GET(request('Bearer wrong'));
  expect(response.status).toBe(401);
  expect(mocks.run).not.toHaveBeenCalled();
});

it('reaches the scheduler with the configured bearer', async () => {
  mocks.run.mockRejectedValueOnce(new Error('stop here'));
  const response = await GET(request('Bearer synthetic-cron'));
  expect(response.status).toBe(500);
  expect(mocks.run).toHaveBeenCalledOnce();
});
