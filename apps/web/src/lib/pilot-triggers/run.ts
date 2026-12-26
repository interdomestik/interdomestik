import { forEachInOrder } from '@/lib/in-order';
import { reportServerError } from '@interdomestik/domain-communications/server-error';

import type { ScheduledTenantWork } from '@interdomestik/database';

export type TenantRun<T> = Readonly<
  { tenantId: string } & ({ ok: true; value: T } | { ok: false })
>;

/** One step for each tenant in turn. A tenant that fails is reported and never stops the others. */
export async function runForEachTenant<T>(
  label: string,
  tenants: readonly ScheduledTenantWork[],
  step: (work: ScheduledTenantWork) => Promise<T>
): Promise<TenantRun<T>[]> {
  const runs: TenantRun<T>[] = [];
  await forEachInOrder(tenants, async work => {
    const { tenantId } = work;
    try {
      runs.push({ tenantId, ok: true, value: await step(work) });
    } catch (error) {
      reportServerError(`[Pilot triggers] ${label} failed for tenant ${tenantId}`, error);
      runs.push({ tenantId, ok: false });
    }
  });
  return runs;
}

export function failedTenants(runs: readonly TenantRun<unknown>[]): string[] {
  return runs.filter(run => !run.ok).map(run => run.tenantId);
}
