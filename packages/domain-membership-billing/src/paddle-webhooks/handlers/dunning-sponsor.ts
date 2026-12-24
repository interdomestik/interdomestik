import type { TenantTransaction } from '@interdomestik/database';
import { resolveRecipientLocale } from '@interdomestik/domain-communications/recipient-locale';
import { reportServerError } from '@interdomestik/domain-communications/server-error';
import { preferredLocaleForTenant } from '@interdomestik/domain-communications/tenant-locale';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

import { readSponsorOutlook, type SponsorOutlook } from '../../sponsor-coverage/outlook';
import { resolveBillingPeriodDate, type SubscriptionEventData } from './dunning-state';

/**
 * ACQ-3b §3.10: a past-due mail keeps only the payment facts when a sponsor covers the member now
 * or coverage starts by the end of the failing period; access then never lapses on this payment.
 */
export function sponsorAccessContinues(
  outlook: SponsorOutlook | undefined,
  periodEnd: Date | null
): boolean {
  if (outlook?.covering) return true;
  return Boolean(outlook?.nextStart && periodEnd && outlook.nextStart <= periodEnd);
}

/** The same decision inside a caller's tenant transaction (delivery holds the subscription lock). */
export async function pastDueAccessContinuesInTx(
  tx: TenantTransaction,
  args: { tenantId: string; userId: string; periodEnd: Date | null; now: Date }
): Promise<boolean> {
  const outlooks = await readSponsorOutlook(tx, args.tenantId, [args.userId], args.now);
  return sponsorAccessContinues(outlooks.get(args.userId), args.periodEnd);
}

/**
 * The language of a mail never decides a payment event: failing or retrying the event here could lose
 * it, apply it after a newer one or outlast the delivery window. A failed read is reported and the mail
 * is written in the tenant's language. Its own transaction keeps the failure away from other reads.
 */
async function readMailLocale(authority: TenantAuthority, userId: string): Promise<string> {
  const { tenantId } = readTenantAuthority(authority);
  try {
    return await withTenantAuthority(authority, tx => resolveRecipientLocale(tx, tenantId, userId));
  } catch (error) {
    reportServerError('Past-due mail language not read; the tenant language is used', error);
    return preferredLocaleForTenant(tenantId);
  }
}

/** What the past-due mail needs about its reader. */
export async function readPastDueMailContext(args: {
  authority: TenantAuthority;
  userId: string;
  sub: SubscriptionEventData;
  now: Date;
}): Promise<{ accessContinues: boolean; locale: string }> {
  const { tenantId } = readTenantAuthority(args.authority);
  const outlooks = await withTenantAuthority(args.authority, tx =>
    readSponsorOutlook(tx, tenantId, [args.userId], args.now)
  );
  const periodEnd = resolveBillingPeriodDate(
    args.sub.currentBillingPeriod?.endsAt,
    args.sub.current_billing_period?.ends_at as string | null | undefined
  );
  return {
    accessContinues: sponsorAccessContinues(outlooks.get(args.userId), periodEnd),
    locale: await readMailLocale(args.authority, args.userId),
  };
}
