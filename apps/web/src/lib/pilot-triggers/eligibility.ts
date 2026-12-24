import { listScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import {
  readSalesWhileClosed,
  readUnverifiedActivations,
} from '@interdomestik/domain-membership-billing/pilot-triggers';

import { raisePilotTrigger } from './raise';
import { failedTenants, runForEachTenant } from './run';

/**
 * Daily: suspension trigger (c), an active membership without a verified payment, and what applies
 * of trigger (b) while new sales are closed. Both alerts repeat every day until corrected.
 */
export async function runEligibilityCheck(
  ingress: IngressCapability<'cron' | 'inngest'>,
  now = new Date()
) {
  const tenants = await listScheduledTenantWork(ingress);
  const activations = await runForEachTenant('activations', tenants, async ({ authority }) => {
    const report = await readUnverifiedActivations(authority, now);
    await raisePilotTrigger(
      authority,
      'activation_without_payment',
      report.unverified.map(({ source, sourceId, kind, fault }) => ({
        key: [source, sourceId, fault],
        entityType: source,
        entityId: sourceId,
        metadata: { kind, fault },
      })),
      { everyRun: true }
    );
    return report;
  });
  const sales = await runForEachTenant('closed sales', tenants, async ({ authority }) => {
    const report = await readSalesWhileClosed(authority);
    if (report.state === 'not_covered_sales_open') return report.state;
    await raisePilotTrigger(
      authority,
      'sale_while_closed',
      report.sales.map(({ source, sourceId }) => ({
        key: [source, sourceId],
        entityType: source,
        entityId: sourceId,
        metadata: {},
      })),
      { everyRun: true }
    );
    return report.sales.length;
  });
  const failed = [...new Set(failedTenants([...activations, ...sales]))];
  return {
    ok: failed.length === 0,
    activations: activations.flatMap(run =>
      run.ok
        ? [
            {
              tenantId: run.tenantId,
              active: run.value.active,
              unverified: run.value.unverified.length,
              imported: run.value.imported,
            },
          ]
        : []
    ),
    /** Per tenant the number of sales while closed, or that sales are open and not covered here. */
    salesWhileClosed: sales.flatMap(run =>
      run.ok ? [{ tenantId: run.tenantId, found: run.value }] : []
    ),
    failed,
  };
}
