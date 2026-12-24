import { and, eq } from '@interdomestik/database';
import { memberLeads, subscriptions } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { lastCoveredDay } from '@interdomestik/domain-membership-billing/membership-calendar';

/**
 * The last covered Skopje day of the membership a lead was converted to, read again when an
 * approval is repeated; null when the lead of this tenant has no converted membership.
 */
export async function readConvertedLastCoveredDay(
  authority: TenantAuthority,
  args: { leadId: string }
): Promise<string | null> {
  const { tenantId } = readTenantAuthority(authority);
  // db-access-guard: tenant-scoped -- reason: the lead and its membership are constrained by the authority tenant
  const [row] = await withTenantAuthority(authority, tx =>
    tx
      .select({ end: subscriptions.currentPeriodEnd })
      .from(memberLeads)
      .innerJoin(
        subscriptions,
        and(
          eq(subscriptions.tenantId, memberLeads.tenantId),
          eq(subscriptions.userId, memberLeads.convertedUserId)
        )
      )
      .where(and(eq(memberLeads.tenantId, tenantId), eq(memberLeads.id, args.leadId)))
      .limit(1)
  );
  return row?.end ? lastCoveredDay(row.end) : null;
}
