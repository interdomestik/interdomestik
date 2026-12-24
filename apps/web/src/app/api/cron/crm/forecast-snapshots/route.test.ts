import type { IngressCapability } from '@interdomestik/database/ingress';
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  authorizeCronRequest: vi.fn(),
  enforceRateLimit: vi.fn(),
  getCrmForecastSnapshotSchedulerStatus: vi.fn(),
  logCrmForecastSnapshotSchedulerResult: vi.fn(),
  record: vi.fn(),
  runCrmForecastSnapshotSchedulerCore: vi.fn(),
}));

vi.mock('@/lib/cron/record-scheduled-run', async importOriginal => ({
  ...(await importOriginal<typeof import('@/lib/cron/record-scheduled-run')>()),
  recordScheduledRunForAll: hoisted.record,
}));
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('../../_auth', () => ({
  authorizeCronRequest: hoisted.authorizeCronRequest,
}));

vi.mock('./_core', async importOriginal => {
  const actual = await importOriginal<typeof import('./_core')>();
  return {
    ...actual,
    getCrmForecastSnapshotSchedulerStatus: hoisted.getCrmForecastSnapshotSchedulerStatus,
    logCrmForecastSnapshotSchedulerResult: hoisted.logCrmForecastSnapshotSchedulerResult,
    runCrmForecastSnapshotSchedulerCore: hoisted.runCrmForecastSnapshotSchedulerCore,
  };
});

import { GET } from './route';

// Stands in for the capability the route's cron admission returns.
const INGRESS = Object.freeze({}) as IngressCapability<'cron'>;

const result = {
  completedAt: '2026-05-14T05:15:01.000Z',
  failedWorkItems: 0,
  snapshotDate: '2026-05-13',
  snapshotsInserted: 1,
  sourceRunId: 'run-1',
  startedAt: '2026-05-14T05:15:00.000Z',
  versionConflicts: 0,
  workItemsConsidered: 1,
  workItemsDeferred: 0,
  workItemsSucceeded: 1,
};

describe('GET /api/cron/crm/forecast-snapshots', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.authorizeCronRequest.mockReturnValue(INGRESS);
    hoisted.getCrmForecastSnapshotSchedulerStatus.mockReturnValue(200);
    hoisted.record.mockResolvedValue(true);
    hoisted.runCrmForecastSnapshotSchedulerCore.mockResolvedValue(result);
  });

  it('returns early when rate limited', async () => {
    hoisted.enforceRateLimit.mockResolvedValue(new Response('limited', { status: 429 }));

    const req = new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots');
    const res = await GET(req);

    expect(res.status).toBe(429);
    expect(await res.text()).toBe('limited');
  });

  it('returns 401 and performs no scheduler work when unauthorized', async () => {
    hoisted.authorizeCronRequest.mockReturnValue(null);

    const req = new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots');
    const res = await GET(req);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: 'Unauthorized' });
    expect(hoisted.runCrmForecastSnapshotSchedulerCore).not.toHaveBeenCalled();
    expect(hoisted.record).not.toHaveBeenCalled();
  });

  it('returns the stable aggregate result when authorized', async () => {
    const req = new NextRequest(
      'http://localhost:3000/api/cron/crm/forecast-snapshots?date=2026-05-13',
      { headers: { authorization: 'Bearer secret' } }
    );
    const res = await GET(req);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ result, success: true });
    expect(hoisted.runCrmForecastSnapshotSchedulerCore).toHaveBeenCalledWith({
      ingress: INGRESS,
      now: expect.any(Date),
      requestedDate: '2026-05-13',
    });
    expect(hoisted.runCrmForecastSnapshotSchedulerCore.mock.calls[0][0].ingress).toBe(INGRESS);
    expect(hoisted.logCrmForecastSnapshotSchedulerResult).toHaveBeenCalledWith(result, 200);
    expect(hoisted.record).toHaveBeenCalledExactlyOnceWith(INGRESS, 'crm-forecast-snapshots', []);
  });

  it('stores why a partial run is no success, and answers a failure when that cannot be stored', async () => {
    const partial = { ...result, failedWorkItems: 1, workItemsConsidered: 2, versionConflicts: 1 };
    hoisted.runCrmForecastSnapshotSchedulerCore.mockResolvedValue(partial);
    hoisted.record.mockResolvedValue(false);

    const res = await GET(new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots'));

    expect(hoisted.record).toHaveBeenCalledExactlyOnceWith(INGRESS, 'crm-forecast-snapshots', [
      'items_failed',
      'version_conflict',
    ]);
    expect(res.status).toBe(500);
  });

  it('returns 500 when every selected work item fails', async () => {
    hoisted.getCrmForecastSnapshotSchedulerStatus.mockReturnValue(500);

    const req = new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots');
    const res = await GET(req);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ result, success: false });
    expect(hoisted.logCrmForecastSnapshotSchedulerResult).toHaveBeenCalledWith(result, 500);
  });

  it('returns fixed English machine-readable errors when the core cannot initialize', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    hoisted.runCrmForecastSnapshotSchedulerCore.mockRejectedValue(new Error('bad date'));

    const req = new NextRequest('http://localhost:3000/api/cron/crm/forecast-snapshots');
    const res = await GET(req);

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
    expect(errorSpy).toHaveBeenCalledWith('[CRM Forecast Snapshot Scheduler] route failed', {
      error: 'bad date',
    });
    expect(hoisted.record).toHaveBeenCalledExactlyOnceWith(INGRESS, 'crm-forecast-snapshots', [
      'unexpected_error',
    ]);

    errorSpy.mockRestore();
  });
});
