import { listScheduledTenantWork, recordScheduledJobRun } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  describeServerError,
  reportServerError,
} from '@interdomestik/domain-communications/server-error';

import { forEachInOrder } from '../in-order';
import type { ScheduledWorkId } from './scheduled-work';

/** The cause of a failed run as a code: the error's name and code, never its message. */
export function failureCause(error: unknown): string {
  const { name: described, code } = describeServerError(error);
  // A built-in error inherits its name, which the shared description does not read.
  const name =
    error instanceof Error && /^[A-Za-z]{1,40}$/.test(error.name) ? error.name : described;
  return code ? `${name}:${code}` : name;
}

/**
 * Stores the outcome of one job run for one tenant. No cause means success. Answers false when the
 * outcome could not be stored; the job must then not answer success.
 */
export async function recordScheduledRun(
  authority: TenantAuthority,
  job: ScheduledWorkId,
  causes: readonly string[]
): Promise<boolean> {
  try {
    await withTenantAuthority(authority, tx => recordScheduledJobRun(tx, authority, job, causes));
    return true;
  } catch (error) {
    reportServerError(`[Scheduled work] ${job}: the outcome could not be stored`, error);
    return false;
  }
}

/** For a job with one outcome for all tenants: stores the same outcome for each of them. */
export async function recordScheduledRunForAll(
  ingress: IngressCapability<'cron' | 'inngest'>,
  job: ScheduledWorkId,
  causes: readonly string[]
): Promise<boolean> {
  try {
    let stored = true;
    await forEachInOrder(await listScheduledTenantWork(ingress), async ({ authority }) => {
      if (!(await recordScheduledRun(authority, job, causes))) stored = false;
    });
    return stored;
  } catch (error) {
    reportServerError(`[Scheduled work] ${job}: the tenants could not be listed`, error);
    return false;
  }
}
