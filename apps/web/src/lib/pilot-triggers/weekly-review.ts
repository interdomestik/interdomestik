import { auditLog, listScheduledTenantWork } from '@interdomestik/database';
import type { IngressCapability } from '@interdomestik/database/ingress';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  readCaseAccessReview,
  type AccessWindow,
  type CaseAccessReview,
} from '@interdomestik/domain-claims/case-access';
import {
  skopjeDate,
  skopjeDayStart,
} from '@interdomestik/domain-membership-billing/membership-calendar';

import { alertCrossTenantAccess } from './case-access';
import { fixedAuditId } from './raise';
import { failedTenants, runForEachTenant } from './run';

type Week = AccessWindow & { monday: string };

/** The last full week in Skopje, Monday to Sunday, before the day of `now`. */
export function lastFullWeek(now: Date): Week {
  const today = skopjeDate(now);
  const daysSinceMonday = (new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7;
  const from = skopjeDayStart(today, -daysSinceMonday - 7);
  return { from, to: skopjeDayStart(today, -daysSinceMonday), monday: skopjeDate(from) };
}

/** The figures of the week, stored once: a repeated run keeps the first row. */
async function storeReview(
  authority: TenantAuthority,
  tenantId: string,
  monday: string,
  review: CaseAccessReview
) {
  await withTenantAuthority(authority, tx =>
    tx
      .insert(auditLog)
      .values({
        id: fixedAuditId(['weekly_review', tenantId, monday]),
        tenantId,
        action: 'case_access.weekly_review',
        entityType: 'case_access_week',
        entityId: monday,
        metadata: { ...review },
      })
      .onConflictDoNothing({ target: auditLog.id })
  );
}

/**
 * Weekly: the figures a person reviews (DIRECTION 6.4, trigger (a)). The search for attempts across
 * tenants runs again over the whole week, so an outage of the hourly run loses nothing.
 */
export async function runCaseAccessWeeklyReview(
  ingress: IngressCapability<'cron' | 'inngest'>,
  now = new Date()
) {
  const { monday, ...window } = lastFullWeek(now);
  const tenants = await listScheduledTenantWork(ingress);
  const alert = await alertCrossTenantAccess(tenants, window);
  const runs = await runForEachTenant('weekly review', tenants, async ({ tenantId, authority }) => {
    const review = await readCaseAccessReview(authority, window);
    await storeReview(authority, tenantId, monday, review);
    return review;
  });
  const failed = [...new Set([...alert.failed, ...failedTenants(runs)])];
  return {
    ok: failed.length === 0 && alert.overLimit.length === 0,
    week: monday,
    tenants: runs.flatMap(run =>
      run.ok
        ? [
            {
              tenantId: run.tenantId,
              openings: run.value.openings,
              refusals: run.value.refusals,
              people: run.value.people.length,
              crossTenant:
                alert.tenants.find(item => item.tenantId === run.tenantId)?.crossTenant ?? 0,
            },
          ]
        : []
    ),
    failed,
    overLimit: alert.overLimit,
  };
}
