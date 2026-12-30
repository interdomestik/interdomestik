import type { TenantTransaction } from '@interdomestik/database';
import {
  notificationDeliveries as deliveries,
  pushSubscriptions,
} from '@interdomestik/database/schema';
import { and, eq, getTableColumns, not, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { EmailTransport } from '../email';
import { recordDeliveryAudit } from './claim-store';
import { deliveryFailureFields } from './finish-fields';
import { claimDeliveryCodes } from './transport';
import type {
  AttemptResult,
  ClaimedDelivery,
  Delivery,
  DeliveryTransport,
  PushDeliverySubscription,
} from './types';

function hasDispatchMarker() {
  return eq(deliveries.lastErrorCode, claimDeliveryCodes.authorized);
}

function lacksDispatchMarker() {
  return sql`${deliveries.lastErrorCode} is distinct from ${claimDeliveryCodes.authorized}`;
}

function isStale() {
  return sql<boolean>`${deliveries.createdAt} + interval '72 hours' <= clock_timestamp()`;
}

export function underLease(row: ClaimedDelivery) {
  return and(
    eq(deliveries.tenantId, row.tenantId),
    eq(deliveries.id, row.id),
    eq(deliveries.state, 'claimed'),
    eq(deliveries.leaseUntil, row.leaseUntil),
    sql`${deliveries.leaseUntil} > clock_timestamp()`
  );
}

export async function readDeliveryUnderLease(tx: TenantTransaction, lease: ClaimedDelivery) {
  const [row] = await tx
    .select({
      ...getTableColumns(deliveries),
      stale: isStale(),
    })
    .from(deliveries)
    .where(underLease(lease))
    .for('update');
  return row;
}

export async function refundNotificationAttempt(
  tx: TenantTransaction,
  row: ClaimedDelivery,
  restoreTransport = false
) {
  const attempts = row.attempts - 1;
  const code = row.lastErrorCode ?? (attempts > 0 ? 'lease_expired' : null);
  const [refunded] = await tx
    .update(deliveries)
    .set({
      state: 'queued',
      leaseUntil: null,
      attempts,
      nextAttemptAt: sql`clock_timestamp()`,
      transport: restoreTransport ? row.transport : undefined,
      lastErrorCode: code,
    })
    .where(and(underLease(row), restoreTransport ? hasDispatchMarker() : lacksDispatchMarker()))
    .returning({ id: deliveries.id });
  return Boolean(refunded);
}

export async function writeNotificationTransport(
  tx: TenantTransaction,
  row: ClaimedDelivery,
  transport: DeliveryTransport,
  callDeadline: number,
  now: () => number
) {
  const [locked] = await tx
    .select({ id: deliveries.id })
    .from(deliveries)
    .where(and(underLease(row), lacksDispatchMarker()))
    .for('update');
  if (!locked) return 'lease_lost';
  const writeStartedAt = now();
  const [written] = await tx
    .update(deliveries)
    .set({ transport, lastErrorCode: claimDeliveryCodes.authorized })
    .where(
      and(
        underLease(row),
        lacksDispatchMarker(),
        sql`${deliveries.leaseUntil} - clock_timestamp() >= interval '5 minutes'`,
        not(isStale())
      )
    )
    .returning({
      remainingLifetimeMs:
        sql`extract(epoch from (${deliveries.createdAt} + interval '72 hours' - clock_timestamp())) * 1000`.mapWith(
          Number
        ),
    });
  if (!written) {
    const [owned] = await tx
      .select({ stale: isStale() })
      .from(deliveries)
      .where(underLease(row))
      .for('update');
    if (owned?.stale) return 'stale';
    return owned && (await refundNotificationAttempt(tx, row)) ? 'lease_short' : 'lease_lost';
  }
  // Include database and transaction latency in the elapsed lifetime before dispatch.
  const expiresAt = writeStartedAt + written.remainingLifetimeMs;
  const afterWrite = now();
  if (expiresAt <= afterWrite || callDeadline - afterWrite >= 1000) return { expiresAt };
  return (await refundNotificationAttempt(tx, row, true)) ? 'budget_short' : 'lease_lost';
}

async function finishDeliveryUnderLease(
  tx: TenantTransaction,
  row: ClaimedDelivery,
  fields: PgUpdateSetSource<typeof deliveries> & { state: Exclude<Delivery['state'], 'claimed'> },
  stale: boolean,
  authorized: boolean
) {
  const [locked] = await tx
    .select({ id: deliveries.id })
    .from(deliveries)
    .where(underLease(row))
    .for('update');
  if (!locked) return 'lease_lost';
  const [finished] = await tx
    .update(deliveries)
    .set(fields)
    .where(
      and(
        underLease(row),
        authorized ? hasDispatchMarker() : lacksDispatchMarker(),
        stale ? isStale() : undefined
      )
    )
    .returning({ id: deliveries.id });
  if (finished) return fields.state;
  if (stale && (await refundNotificationAttempt(tx, row, authorized))) return 'queued';
  return 'lease_lost';
}

export async function finishNotificationDelivery(
  tx: TenantTransaction,
  row: ClaimedDelivery,
  result: AttemptResult,
  locale: Delivery['locale'],
  transport: DeliveryTransport | null,
  configured: readonly EmailTransport[],
  subscription?: PushDeliverySubscription
) {
  let state: Delivery['state'];
  let unknown = false;
  let fields: PgUpdateSetSource<typeof deliveries> = {};
  const stale = 'skip' in result && result.skip === 'stale';
  if ('skip' in result) {
    state = 'skipped';
    fields = {
      skipReason: result.skip,
      ...(stale && { transport: row.transport }),
    };
  } else if (result.ok) {
    state = 'sent';
    fields = { sentAt: sql`clock_timestamp()`, avoidTransport: null };
  } else {
    ({ state, fields, unknown } = deliveryFailureFields(row, result, transport, configured));
  }

  const finishedState = await finishDeliveryUnderLease(
    tx,
    row,
    {
      lastErrorCode: null,
      lastErrorDetail: null,
      ...fields,
      state,
      leaseUntil: null,
      terminalAt: state === 'queued' ? null : sql`clock_timestamp()`,
      ...(locale && { locale }),
    },
    stale,
    transport !== null
  );
  if (finishedState !== 'failed' && finishedState !== 'skipped') return finishedState;
  const failureCode = 'code' in result ? result.code : undefined;
  if (
    !unknown &&
    failureCode === 'subscription_gone' &&
    row.channel === 'push' &&
    row.pushSubscriptionId &&
    subscription
  ) {
    await tx
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.tenantId, row.tenantId),
          eq(pushSubscriptions.userId, row.recipientUserId),
          eq(pushSubscriptions.id, row.pushSubscriptionId),
          sql`${pushSubscriptions}."xmin"::text = ${subscription.version}`
        )
      );
  }
  await recordDeliveryAudit(tx, row, 'notification.delivery_failed', {
    code: 'skip' in result ? result.skip : failureCode,
    disposition: unknown ? 'unconfirmed' : undefined,
  });
  return unknown ? 'unconfirmed' : finishedState;
}

export { claimNotificationDelivery, recordDeliveryAudit } from './claim-store';
