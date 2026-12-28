import type { TenantTransaction } from '@interdomestik/database';
import { notificationDeliveries as deliveries } from '@interdomestik/database/schema';
import { and, eq, isNotNull, isNull, or, sql } from 'drizzle-orm';
import {
  accessTenant,
  deliveryOrder,
  deliveryRanks,
  safeFailureCause,
  type DeliveryPage,
} from './delivery-list';
import { recordDeliveryAudit } from './store';

const eligibleForRedrive = and(
  eq(deliveries.state, 'failed'),
  isNull(deliveries.dispatchAuthorizedAt),
  sql`${deliveries.createdAt} + interval '72 hours' > statement_timestamp()`,
  sql`${deliveries.lastErrorCode} IS DISTINCT FROM 'subscription_gone'`
);

export async function projectClaimDeliveries(tx: TenantTransaction, page: DeliveryPage) {
  const rank = deliveryRanks.claim;
  const order = deliveryOrder(deliveries.createdAt, deliveries.id, rank, page.cursor);
  const expired = and(
    eq(deliveries.state, 'claimed'),
    isNotNull(deliveries.dispatchAuthorizedAt),
    sql`${deliveries.leaseUntil} <= statement_timestamp()`
  );
  const state = eq(deliveries.state, page.status);
  const rows = await tx
    .select({
      id: deliveries.id,
      kind: deliveries.kind,
      channel: deliveries.channel,
      claimId: deliveries.claimId,
      attempts: deliveries.attempts,
      createdAt: order.createdAt,
      terminalAt: sql<string | null>`coalesce(${deliveries.terminalAt}, ${deliveries.leaseUntil})`,
      redrive: sql<boolean>`(${eligibleForRedrive}) IS TRUE`,
      code: deliveries.lastErrorCode,
    })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.tenantId, accessTenant),
        page.status === 'unconfirmed' ? or(state, expired) : state,
        order.before
      )
    )
    .orderBy(...order.order)
    .limit(page.limit + 1);
  return rows.map(({ code, ...row }) => ({
    ...row,
    rank,
    cause: page.status === 'failed' ? safeFailureCause(code) : unconfirmedCause(code),
  }));
}

function unconfirmedCause(code: string | null) {
  return code === 'acceptance_unknown'
    ? ('acceptance_unknown' as const)
    : ('finish_missing' as const);
}

export async function listFailedNotificationDeliveries(
  tx: TenantTransaction,
  { limit, cursor }: { limit: number; cursor?: { createdAt: string; id: string } }
) {
  const size = Math.min(limit, 50);
  const status = 'failed';
  const rank = deliveryRanks.claim;
  const rows = await projectClaimDeliveries(tx, {
    limit: size,
    status,
    cursor: cursor && { ...cursor, rank, status },
  });
  const items = rows.slice(0, size);
  const last = items.at(-1);
  return {
    items,
    cursor: rows.length > size && last ? { createdAt: last.createdAt, id: last.id } : null,
  };
}

export async function redriveNotificationDelivery(
  tx: TenantTransaction,
  id: string,
  actor?: { actorId: string; actorRole?: string }
) {
  const [row] = await tx
    .update(deliveries)
    .set({
      state: 'queued',
      attempts: 0,
      terminalAt: null,
      lastErrorCode: null,
      lastErrorDetail: null,
      avoidTransport: null,
      nextAttemptAt: sql`clock_timestamp()`,
    })
    .where(and(eq(deliveries.tenantId, accessTenant), eq(deliveries.id, id), eligibleForRedrive))
    .returning({ id: deliveries.id, kind: deliveries.kind, tenantId: deliveries.tenantId });
  if (!row) return false;
  await recordDeliveryAudit(tx, row, 'notification.delivery_redriven', actor ?? {});
  return true;
}
