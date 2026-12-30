import { listScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { runNotificationDeliveries } from '@interdomestik/domain-claims/claims/notification-delivery-runner';
import { claimNotificationDeliveryDeps } from './claim-notification-delivery-deps';
import { failureCause, recordScheduledRun } from './cron/record-scheduled-run';
import { OUT_OF_TIME } from './cron/scheduled-work';
import { forEachInOrder } from './in-order';

const JOB = 'notification-deliveries';

/** Drains the due deliveries of every tenant and stores each tenant's outcome with its causes. */
export async function runNotificationDeliverySchedule(
  ingress: IngressCapability<'inngest' | 'cron'>
) {
  const startedAt = performance.now();
  const rotation = Math.floor(Date.now() / 300_000);
  const tenants = await listScheduledTenantWork(ingress);
  const offset = tenants.length ? rotation % tenants.length : 0;
  const ordered = [...tenants.slice(offset), ...tenants.slice(0, offset)];
  const summary = {
    tenants: 0,
    tenantFailures: 0,
    tenantsDeferred: 0,
    outcomesNotStored: 0,
    sent: 0,
    skipped: 0,
    queued: 0,
    failed: 0,
    unconfirmed: 0,
    leaseLost: 0,
    leaseShort: 0,
    budgetShort: 0,
  };
  const store = async (authority: TenantAuthority, causes: readonly string[]) => {
    if (await recordScheduledRun(authority, JOB, causes)) return true;
    summary.outcomesNotStored++;
    return false;
  };
  await forEachInOrder(ordered, async ({ tenantId, authority }) => {
    const budgetMs = 240_000 - (performance.now() - startedAt);
    if (budgetMs < 90_000) {
      summary.tenantsDeferred++;
      if (!(await store(authority, [OUT_OF_TIME]))) summary.tenantFailures++;
      return;
    }
    let causes: string[];
    try {
      const result = await runNotificationDeliveries(authority, claimNotificationDeliveryDeps, {
        budgetMs,
        providerTimeoutMs: 60_000,
      });
      summary.tenants++;
      summary.sent += result.sent;
      summary.skipped += result.skipped;
      summary.queued += result.queued;
      summary.failed += result.failed;
      summary.unconfirmed += result.unconfirmed;
      summary.leaseLost += result.lease_lost;
      summary.leaseShort += result.lease_short;
      summary.budgetShort += result.budget_short;
      causes = result.failures.map(failure => failure.code);
      // What is still due must not look like a finished run.
      if (!result.drained) causes.push(OUT_OF_TIME);
    } catch (error) {
      const code = error instanceof Error ? error.name : 'UnknownError';
      console.error('[Notification deliveries] Tenant run failed', {
        tenantId,
        error: new Error('Notification tenant run failed', { cause: code }),
      });
      summary.tenantFailures++;
      await store(authority, [failureCause(error)]);
      return;
    }
    // An outcome that could not be stored must not look like a success.
    if (!(await store(authority, causes))) summary.tenantFailures++;
  });
  return summary;
}
