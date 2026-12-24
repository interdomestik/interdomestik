import type { IngressCapability } from '@interdomestik/database/ingress';
import { configuredEmailTransports } from '@interdomestik/domain-communications/email';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import {
  queueMembershipRenewalNotices,
  runMembershipRenewalNotices,
  type RenewalNoticeJobDeps,
  type RenewalRunSummary,
} from '@interdomestik/domain-membership-billing/renewal-notices';
import { RENEWAL_NOTICE_SCHEDULE } from '@interdomestik/domain-membership-billing/renewal-notices/schedule';

import { runScheduledWork, type ScheduledRunResult } from './cron/run-scheduled-work';
import { mailSupportAddress } from './mail-support-address';
import { coerceTenantId, resolveTenantAppOrigin } from './tenant/tenant-hosts';
import { formatPilotDate } from './utils/date';

const TIMEOUT_MS = 30_000;
const FINISH_RESERVE_MS = 10_000;

/** What the notices of one tenant are sent with, or the code of what is missing. */
function noticeDeps(
  tenantId: string
): RenewalNoticeJobDeps | 'tenant_without_origin' | 'email_unconfigured' {
  const tenant = coerceTenantId(tenantId);
  if (!tenant) return 'tenant_without_origin';
  // Checked before a notice is claimed: without a provider an authorized notice would be held.
  const [transport] = configuredEmailTransports();
  if (!transport) return 'email_unconfigured';
  const origin = resolveTenantAppOrigin(tenant);
  return {
    transport,
    timeoutMs: TIMEOUT_MS,
    finishReserveMs: FINISH_RESERVE_MS,
    supportEmail: mailSupportAddress(),
    formatDate: (date, locale) => formatPilotDate(date, locale, ''),
    renewUrl: locale => `${origin}/${locale}/member/membership`,
    reportError: error => reportServerError('[Renewal notices] A notice step failed', error),
  };
}

/** A stored provider refusal or unknown answer (`held`) is a failed item too: staff must look. */
function causesOf(summary: RenewalRunSummary): string[] {
  const codes = summary.failures.map(failure => failure.code);
  return summary.held > 0 ? [...codes, 'needs_reconciliation'] : codes;
}

/** One pass of the renewal notice job over all tenants; the database keys make a repeat harmless. */
export function runMembershipRenewalNoticeSchedule(
  ingress: IngressCapability<'inngest'>,
  pass: Pick<NonNullable<Parameters<typeof runScheduledWork>[3]>, 'carried' | 'continues'> = {}
): Promise<ScheduledRunResult> {
  return runScheduledWork(
    RENEWAL_NOTICE_SCHEDULE.id,
    ingress,
    async ({ tenantId, authority }, budgetMs) => {
      const deps = noticeDeps(tenantId);
      if (typeof deps === 'string') {
        // The notices still wait in the queue; a tenant with a closed switch misses nothing.
        const { disabled } = await queueMembershipRenewalNotices(authority, new Date());
        return { causes: [deps], disabled };
      }
      const summary = await runMembershipRenewalNotices(authority, deps, { budgetMs });
      return {
        causes: causesOf(summary),
        disabled: summary.disabled,
        deferred: summary.deferred,
      };
    },
    { ...pass, tenantMinimumMs: TIMEOUT_MS + FINISH_RESERVE_MS }
  );
}
