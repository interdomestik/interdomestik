import type { TenantTransaction } from '@interdomestik/database';
import { PROVEN_NOT_ACCEPTED, provesNotAccepted } from '@interdomestik/database/constants';
import { notificationDeliveries as deliveries } from '@interdomestik/database/schema';
import { and, desc, eq, lt, or, sql } from 'drizzle-orm';
import { accessTenant, deliveryRanks, safeFailureCause, type DeliveryPage } from './delivery-list';
import { recordDeliveryAudit } from './store';
import { claimDeliveryCodes } from './transport';

export async function projectClaimDeliveries(tx: TenantTransaction, page: DeliveryPage) {
  const rank = deliveryRanks.claim;
  const { cursor, status } = page;
  const rows = await tx
    .select({
      id: deliveries.id,
      kind: deliveries.kind,
      channel: deliveries.channel,
      claimId: deliveries.claimId,
      attempts: deliveries.attempts,
      createdAt: sql<string>`to_char(${deliveries.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      terminalAt: sql<string | null>`coalesce(${deliveries.terminalAt}, ${deliveries.leaseUntil})`,
      redrive: sql<boolean>`(
        ${deliveries.state} = 'failed'
        and ${deliveries.lastErrorCode} in ${PROVEN_NOT_ACCEPTED}
        and ${deliveries.createdAt} + interval '72 hours' > statement_timestamp()
        and ${deliveries.lastErrorCode} is distinct from 'subscription_gone'
      ) is true`,
      code: deliveries.lastErrorCode,
      state: deliveries.state,
    })
    .from(deliveries)
    .where(
      and(
        eq(deliveries.tenantId, accessTenant),
        status === 'unconfirmed'
          ? sql`(
              (${deliveries.state} = 'failed'
                and (${deliveries.lastErrorCode} in ${PROVEN_NOT_ACCEPTED}) is not true)
              or (${deliveries.state} = 'claimed'
                and ${deliveries.lastErrorCode} = ${claimDeliveryCodes.authorized}
                and ${deliveries.leaseUntil} <= statement_timestamp())
            )`
          : sql`${deliveries.state} = 'failed'
            and ${deliveries.lastErrorCode} in ${PROVEN_NOT_ACCEPTED}`,
        cursor &&
          or(
            lt(deliveries.createdAt, cursor.createdAt),
            rank < cursor.rank ? eq(deliveries.createdAt, cursor.createdAt) : undefined,
            rank === cursor.rank
              ? and(
                  eq(deliveries.createdAt, cursor.createdAt),
                  sql`(${deliveries.id}::text) COLLATE "C" < ${cursor.id}`
                )
              : undefined
          )
      )
    )
    .orderBy(desc(deliveries.createdAt), desc(sql`(${deliveries.id}::text) COLLATE "C"`))
    .limit(page.limit + 1);
  return rows.map(({ code, state, ...row }) => ({
    ...row,
    rank,
    cause:
      page.status === 'failed' && provesNotAccepted(code)
        ? safeFailureCause(code)
        : unconfirmedCause(code, state),
  }));
}

function unconfirmedCause(code: string | null, state: string) {
  return code === claimDeliveryCodes.missing ||
    (state === 'claimed' && code === claimDeliveryCodes.authorized)
    ? claimDeliveryCodes.missing
    : claimDeliveryCodes.unknown;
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
    .where(
      and(
        eq(deliveries.tenantId, accessTenant),
        eq(deliveries.id, id),
        eq(deliveries.state, 'failed'),
        sql`${deliveries.lastErrorCode} in ${PROVEN_NOT_ACCEPTED}`,
        sql`${deliveries.createdAt} + interval '72 hours' > statement_timestamp()`,
        sql`${deliveries.lastErrorCode} IS DISTINCT FROM 'subscription_gone'`
      )
    )
    .returning({ id: deliveries.id, kind: deliveries.kind, tenantId: deliveries.tenantId });
  if (!row) return false;
  await recordDeliveryAudit(tx, row, 'notification.delivery_redriven', actor ?? {});
  return true;
}
