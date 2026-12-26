import { getForecastSnapshotLastSuccess } from '@/lib/cron/forecast-snapshot-last-success';
import { failureCause, recordScheduledRunForAll } from '@/lib/cron/record-scheduled-run';
import { enforceRateLimit } from '@/lib/rate-limit';
import { NextRequest, NextResponse } from 'next/server';

import { authorizeCronRequest } from '../../_auth';
import {
  assertNoCrmForecastSnapshotSchedulerPiiKeys,
  getCrmForecastSnapshotSchedulerStatus,
  logCrmForecastSnapshotSchedulerResult,
  runCrmForecastSnapshotSchedulerCore,
  type CrmForecastSnapshotSchedulerResult,
} from './_core';

const JOB = 'crm-forecast-snapshots';

/** Why a finished run does not count as a success; its items are logged one by one in the core. */
function causesOf(body: { success: boolean; result: CrmForecastSnapshotSchedulerResult }) {
  if (getForecastSnapshotLastSuccess(body) !== null) return [];
  const { failedWorkItems, versionConflicts, workItemsDeferred } = body.result;
  const causes = [
    failedWorkItems > 0 && 'items_failed',
    versionConflicts > 0 && 'version_conflict',
    workItemsDeferred > 0 && 'budget_exhausted',
  ].filter(cause => cause !== false);
  return causes.length > 0 ? causes : ['incomplete_result'];
}

export async function GET(request: NextRequest) {
  const limited = await enforceRateLimit({
    name: 'api/cron/crm/forecast-snapshots',
    limit: 10,
    windowSeconds: 60,
    headers: request.headers,
    productionSensitive: true,
  });
  if (limited) return limited;

  const ingress = authorizeCronRequest({
    authorizationHeader: request.headers.get('authorization'),
  });
  if (!ingress) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const result = await runCrmForecastSnapshotSchedulerCore({
      ingress,
      now: new Date(),
      requestedDate: request.nextUrl.searchParams.get('date'),
    });
    assertNoCrmForecastSnapshotSchedulerPiiKeys(result);
    const status = getCrmForecastSnapshotSchedulerStatus(result);
    logCrmForecastSnapshotSchedulerResult(result, status);

    const body = { result, success: status === 200 };
    if (!(await recordScheduledRunForAll(ingress, JOB, causesOf(body)))) {
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
    return NextResponse.json(body, { status });
  } catch (error) {
    await recordScheduledRunForAll(ingress, JOB, [failureCause(error)]);
    console.error('[CRM Forecast Snapshot Scheduler] route failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
