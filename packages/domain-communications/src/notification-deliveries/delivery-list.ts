import { and, desc, eq, lt, or, sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

export const deliveryRanks = {
  claim: 1,
  outcome: 2,
  sponsor: 3,
  individual: 4,
  company: 5,
} as const;
type Rank = (typeof deliveryRanks)[keyof typeof deliveryRanks];

export type DeliveryView = 'failed' | 'unconfirmed';
export type DeliveryCursor = { createdAt: string; rank: Rank; id: string; status: DeliveryView };
export type DeliveryPage = { status: DeliveryView; limit: number; cursor?: DeliveryCursor };

export function deliveryOrder(
  time: AnyPgColumn,
  id: AnyPgColumn,
  rank: Rank,
  cursor?: DeliveryCursor
) {
  const idKey = sql<string>`(${id}::text) COLLATE "C"`;
  let before: SQL | undefined;
  if (cursor) {
    const earlier = lt(time, cursor.createdAt);
    const tied = eq(time, cursor.createdAt);
    before = earlier;
    if (rank < cursor.rank) before = or(earlier, tied);
    if (rank === cursor.rank) before = or(earlier, and(tied, sql`${idKey} < ${cursor.id}`));
  }
  return {
    before,
    order: [desc(time), desc(idKey)] as const,
    createdAt: sql<string>`to_char(${time} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  };
}

export const accessTenant = sql<string>`(select current_setting('app.current_access_tenant_id', true))::text`;

export function safeFailureCause(code: string | null) {
  switch (code) {
    case 'smtp_pre_acceptance':
    case 'smtp_rejected':
    case 'resend_pre_acceptance':
    case 'resend_rejected':
    case 'push_failed':
    case 'subscription_gone':
      return 'provider_refused';
    case 'recipient_missing':
    case 'recipient_changed':
    case 'recipient_unverified':
      return 'recipient_ineligible';
    case 'recipient_locale_unavailable':
      return 'locale_unavailable';
    case 'missing_vapid':
    case 'email_unconfigured':
    case 'transport_unavailable':
      return 'transport_unavailable';
    case 'render_failed':
    case 'facts_unavailable':
      return 'preparation_failed';
    case 'lease_expired':
    case 'transport_deadline_elapsed':
      return 'schedule_expired';
    default:
      return 'acceptance_unknown';
  }
}
