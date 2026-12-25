import { readScheduledJobRuns, type ScheduledJobRunState } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

import { canAccessAdminUsers } from '@/features/admin/access/admin-capabilities';

import { scheduledWork, type ScheduledWork } from './scheduled-work';

export type ScheduledWorkStatus = Pick<ScheduledWork, 'state' | 'schedule'> &
  Omit<ScheduledJobRunState, 'lastRunAt'> & { lastRunAt: string | null };

/**
 * Every registered job with its schedule and its last success for the reader's tenant. A job that
 * never finished a run has null times; an unreadable record is an error, never "no run".
 */
export async function readScheduledWorkStatus(
  authority: TenantAuthority
): Promise<ScheduledWorkStatus[]> {
  const { purpose, principal } = readTenantAuthority(authority);
  if (purpose !== 'session' || !canAccessAdminUsers(principal?.role)) {
    throw new Error('Only an administrator reads the state of scheduled work');
  }
  const stored = await withTenantAuthority(authority, tx => readScheduledJobRuns(tx, authority));
  const runs = new Map(stored.map(run => [run.jobId, run]));
  return Object.entries(scheduledWork).map(([jobId, { state, schedule }]) => ({
    lastRunAt: null,
    lastSuccessAt: null,
    lastFailureAt: null,
    lastFailureCauses: [],
    ...runs.get(jobId),
    jobId,
    state,
    schedule,
  }));
}
