import { listScheduledTenantWork, type ScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import { reportServerError } from '@interdomestik/domain-communications/server-error';

import { forEachInOrder } from '../in-order';
import { failureCause, recordScheduledRun } from './record-scheduled-run';
import { OUT_OF_TIME, OUTCOME_NOT_STORED, type ScheduledWorkId } from './scheduled-work';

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

type Failure = ScheduledRunResult['failures'][number];

type RunOptions = Readonly<{
  budgetMs?: number;
  tenantMinimumMs?: number;
  /** The failures of earlier passes of the same invocation: they still count for their tenant. */
  carried?: readonly Failure[];
  /** Another pass follows when time runs out, so unfinished work is not a failure yet. */
  continues?: boolean;
}>;

/**
 * Runs one scheduled job for every tenant in turn, inside one time budget, and stores each
 * tenant's outcome. A failing tenant never stops the others. A success is stored only when no
 * other pass follows, and never for a tenant that failed in an earlier pass.
 */
export async function runScheduledWork(
  job: ScheduledWorkId,
  ingress: IngressCapability<'cron' | 'inngest'>,
  runTenant: (work: ScheduledTenantWork, budgetMs: number) => Promise<TenantRunOutcome>,
  { budgetMs = 240_000, tenantMinimumMs = 0, carried = [], continues = false }: RunOptions = {}
): Promise<ScheduledRunResult> {
  const startedAt = performance.now();
  const earlier = new Map(carried.map(({ tenantId, causes }) => [tenantId, causes]));
  const failures = new Map<string, readonly string[]>(earlier);
  const succeeded: ScheduledTenantWork[] = [];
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

  async function store({ tenantId, authority }: ScheduledTenantWork, causes: readonly string[]) {
    if (await recordScheduledRun(authority, job, causes)) return;
    failures.set(tenantId, [...causes, OUTCOME_NOT_STORED]);
  }

  await forEachInOrder(await listScheduledTenantWork(ingress), async work => {
    const outcome = await outcomeOf(work);
    if (outcome.disabled) return;
    tenants += 1;
    if (outcome.deferred) deferred = true;
    const failed = [...new Set([...(earlier.get(work.tenantId) ?? []), ...outcome.causes])];
    const causes = outcome.deferred ? [...failed, OUT_OF_TIME] : failed;
    if (causes.length === 0) {
      succeeded.push(work);
      return;
    }
    failures.set(work.tenantId, causes);
    if (failed.length > 0 || !continues) await store(work, causes);
  });
  if (!(deferred && continues)) await forEachInOrder(succeeded, work => store(work, []));
  return {
    ok: failures.size === 0,
    deferred,
    tenants,
    failures: [...failures].map(([tenantId, causes]) => ({ tenantId, causes })),
  };
}
