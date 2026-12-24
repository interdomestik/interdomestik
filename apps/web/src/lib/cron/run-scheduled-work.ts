import { listScheduledTenantWork, type ScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import { reportServerError } from '@interdomestik/domain-communications/server-error';

import { forEachInOrder } from '../in-order';
import { failureCause, recordScheduledRun } from './record-scheduled-run';
import { OUT_OF_TIME, type ScheduledWorkId } from './scheduled-work';

/** What one tenant's run did. Every failed item names its cause as a code without personal data. */
export type TenantRunOutcome = Readonly<{
  causes: readonly string[];
  /** The job is switched off for this tenant: nothing ran, so nothing is recorded. */
  disabled?: boolean;
  /** Work is left over for lack of time; a following run continues. */
  deferred?: boolean;
}>;

export type ScheduledRunResult = Readonly<{
  /** False after any failed item, thrown step, unstored outcome or unfinished work. */
  ok: boolean;
  deferred: boolean;
  tenants: number;
  failures: readonly Readonly<{ tenantId: string; causes: readonly string[] }>[];
}>;

/**
 * Runs one scheduled job for every tenant in turn, inside one time budget, and stores each
 * tenant's outcome. A failing tenant never stops the others.
 */
export async function runScheduledWork(
  job: ScheduledWorkId,
  ingress: IngressCapability<'cron' | 'inngest'>,
  runTenant: (work: ScheduledTenantWork, budgetMs: number) => Promise<TenantRunOutcome>,
  { budgetMs = 240_000, tenantMinimumMs = 0 } = {}
): Promise<ScheduledRunResult> {
  const startedAt = performance.now();
  const failures: { tenantId: string; causes: readonly string[] }[] = [];
  let deferred = false;
  let tenants = 0;

  async function outcomeOf(work: ScheduledTenantWork): Promise<TenantRunOutcome> {
    const remaining = budgetMs - (performance.now() - startedAt);
    if (remaining < tenantMinimumMs) return { causes: [], deferred: true };
    try {
      return await runTenant(work, remaining);
    } catch (error) {
      reportServerError(`[Scheduled work] ${job}: a tenant run failed`, error);
      return { causes: [failureCause(error)] };
    }
  }

  await forEachInOrder(await listScheduledTenantWork(ingress), async work => {
    const outcome = await outcomeOf(work);
    if (outcome.disabled) return;
    tenants += 1;
    if (outcome.deferred) deferred = true;
    const causes = outcome.deferred ? [...outcome.causes, OUT_OF_TIME] : outcome.causes;
    const stored = await recordScheduledRun(work.authority, job, causes);
    if (causes.length > 0 || !stored) {
      failures.push({
        tenantId: work.tenantId,
        causes: stored ? causes : [...causes, 'outcome_not_stored'],
      });
    }
  });
  return { ok: failures.length === 0, deferred, tenants, failures };
}
