import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { POST } from './route';

// The real cron admission; only the backfill, the tenant list and the limiter are replaced.
const mocks = vi.hoisted(() => ({ list: vi.fn(), run: vi.fn() }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@interdomestik/database', async load => ({
  ...(await load<typeof import('@interdomestik/database')>()),
  listScheduledTenantWork: mocks.list,
}));
vi.mock('./_core', async load => ({
  ...(await load<typeof import('./_core')>()),
  runCrmForecastSnapshotBackfillCore: mocks.run,
}));

const request = (authorization: string) =>
  new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots/backfill', {
    method: 'POST',
    headers: { authorization },
    body: JSON.stringify({ tenantId: 'tenant-1', fromDate: '2026-05-14', toDate: '2026-05-14' }),
  });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CRON_SECRET', 'synthetic-cron');
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.list.mockResolvedValue([
    { tenantId: 'tenant-1', authority: mintTestTenantAuthority('tenant-1') },
  ]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it('refuses a wrong bearer before any backfill work', async () => {
  const response = await POST(request('Bearer wrong'));
  expect(response.status).toBe(401);
  expect(mocks.list).not.toHaveBeenCalled();
  expect(mocks.run).not.toHaveBeenCalled();
});

it('reaches the backfill with the configured bearer', async () => {
  mocks.run.mockRejectedValueOnce(new Error('stop here'));
  const response = await POST(request('Bearer synthetic-cron'));
  expect(response.status).toBe(500);
  expect(mocks.run).toHaveBeenCalledOnce();
});
