import { and, eq, membershipRenewalNotices, subscriptions, user } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { gt, inArray, lte } from 'drizzle-orm';
import { nanoid } from 'nanoid';

import { planMembershipRenewalNotices, RENEWAL_NOTICE_READ_DAYS } from './plan';
import { renewalNoticeEnabledInTx } from './switch';

export type QueueResult = { disabled: boolean; queued: number };

/**
 * Queues one notice per member period, from one calendar month before its last covered day. The
 * query only narrows the rows; the plan decides. A second run inserts nothing for the same member
 * and period (the conflict targets the tenant-scoped unique period). Nothing is queued unless the
 * tenant switch is enabled. Tenant context comes only from the authority.
 */
export async function queueMembershipRenewalNotices(
  authority: TenantAuthority,
  now: Date
): Promise<QueueResult> {
  const { tenantId, accessTenantId, purpose, principal } = readTenantAuthority(authority);
  // Only the scheduled run enqueues: no member, staff or other session may reserve notices.
  if (purpose !== 'scheduled-work' || principal !== null || tenantId !== accessTenantId) {
    throw new Error('Renewal notices are queued only by scheduled work');
  }
  return withTenantAuthority(authority, async tx => {
    if (!(await renewalNoticeEnabledInTx(tx, tenantId))) return { disabled: true, queued: 0 };
    const horizon = new Date(now.getTime() + RENEWAL_NOTICE_READ_DAYS * 86_400_000);
    const rows = await tx
      .select({
        id: subscriptions.id,
        tenantId: subscriptions.tenantId,
        userId: subscriptions.userId,
        status: subscriptions.status,
        provider: subscriptions.provider,
        currentPeriodEnd: subscriptions.currentPeriodEnd,
        cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
        canceledAt: subscriptions.canceledAt,
      })
      .from(subscriptions)
      .innerJoin(
        user,
        and(eq(user.tenantId, subscriptions.tenantId), eq(user.id, subscriptions.userId))
      )
      .where(
        and(
          eq(subscriptions.tenantId, tenantId),
          eq(user.role, 'member'),
          inArray(subscriptions.status, ['active', 'trialing']),
          gt(subscriptions.currentPeriodEnd, now),
          lte(subscriptions.currentPeriodEnd, horizon)
        )
      );
    const planned = planMembershipRenewalNotices(tenantId, rows, now);
    if (planned.length === 0) return { disabled: false, queued: 0 };
    const inserted = await tx
      .insert(membershipRenewalNotices)
      .values(
        planned.map(notice => ({
          id: nanoid(),
          tenantId,
          memberUserId: notice.memberUserId,
          subscriptionId: notice.subscriptionId,
          periodEnd: notice.periodEnd,
        }))
      )
      .onConflictDoNothing({
        target: [
          membershipRenewalNotices.tenantId,
          membershipRenewalNotices.subscriptionId,
          membershipRenewalNotices.periodEnd,
        ],
      })
      .returning({ id: membershipRenewalNotices.id });
    return { disabled: false, queued: inserted.length };
  });
}
