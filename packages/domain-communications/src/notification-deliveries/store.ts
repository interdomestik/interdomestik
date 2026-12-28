import type { TenantTransaction } from '@interdomestik/database';
import {
  auditLog,
  notificationDeliveries as deliveries,
  pushSubscriptions,
} from '@interdomestik/database/schema';
import { and, eq, getTableColumns, inArray, not, or, sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import { randomUUID } from 'node:crypto';
import type { EmailTransport } from '../email';
import { claimDeliveryCodes, failureTransition } from './transport';
import type {
  AttemptResult,
  ClaimedDelivery,
  Delivery,
  DeliveryTransport,
  PushDeliverySubscription,
} from './types';

function dispatchMarker(expected: boolean) {
  return expected
    ? eq(deliveries.lastErrorCode, claimDeliveryCodes.authorized)
    : sql`${deliveries.lastErrorCode} is distinct from ${claimDeliveryCodes.authorized}`;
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

export async function recordDeliveryAudit(
  tx: TenantTransaction,
  row: Pick<Delivery, 'id' | 'kind' | 'tenantId'>,
  action: 'notification.delivery_failed' | 'notification.delivery_redriven',
  extras: { code?: string; actorId?: string; actorRole?: string }
) {
  await tx.insert(auditLog).values({
    id: randomUUID(),
    tenantId: row.tenantId,
    action,
    entityType: 'notification_delivery',
    entityId: row.id,
    actorId: extras.actorId,
    actorRole: extras.actorRole,
    metadata: { kind: row.kind, ...(extras.code ? { code: extras.code } : {}) },
  });
}

export async function claimNotificationDelivery(
  tx: TenantTransaction,
  tenantId: string,
  ids?: readonly string[]
) {
  if (ids?.length === 0) return null;
  const [row] = await tx
    .select()
    .from(deliveries)
    .where(
      and(
        eq(deliveries.tenantId, tenantId),
        or(
          and(eq(deliveries.state, 'queued'), sql`${deliveries.nextAttemptAt} <= now()`),
          and(eq(deliveries.state, 'claimed'), sql`${deliveries.leaseUntil} < now()`)
        ),
        ids && inArray(deliveries.id, ids)
      )
    )
    .orderBy(deliveries.nextAttemptAt, deliveries.id)
    .limit(1)
    .for('update', { skipLocked: true });
  if (!row) return null;
  const selected = and(eq(deliveries.tenantId, tenantId), eq(deliveries.id, row.id));
  const authorized = row.lastErrorCode === claimDeliveryCodes.authorized;
  if (authorized || row.attempts >= 8) {
    const status = authorized ? 'unconfirmed' : 'failed';
    const code = authorized ? claimDeliveryCodes.missing : 'lease_expired';
    await tx
      .update(deliveries)
      .set({
        state: 'failed',
        leaseUntil: null,
        terminalAt: sql`clock_timestamp()`,
        lastErrorCode: code,
        lastErrorDetail: null,
      })
      .where(selected);
    if (status === 'failed') {
      await recordDeliveryAudit(tx, row, 'notification.delivery_failed', { code });
    }
    return { status, id: row.id, code };
  }

  const [claimed] = await tx
    .update(deliveries)
    .set({
      state: 'claimed',
      leaseUntil: sql`clock_timestamp() + interval '10 minutes'`,
      attempts: row.attempts + 1,
    })
    .where(selected)
    .returning();
  if (!claimed?.leaseUntil) throw new Error('Claimed delivery has no lease');
  return { status: 'claimed' as const, row: { ...claimed, leaseUntil: claimed.leaseUntil } };
}

export async function refundNotificationAttempt(
  tx: TenantTransaction,
  row: ClaimedDelivery,
  restoreTransport = false
) {
  const [refunded] = await tx
    .update(deliveries)
    .set({
      state: 'queued',
      leaseUntil: null,
      attempts: row.attempts - 1,
      nextAttemptAt: sql`clock_timestamp()`,
      ...(restoreTransport && { transport: row.transport, lastErrorCode: row.lastErrorCode }),
    })
    .where(and(underLease(row), dispatchMarker(restoreTransport)))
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
    .where(and(underLease(row), dispatchMarker(false)))
    .for('update');
  if (!locked) return 'lease_lost';
  const writeStartedAt = now();
  const [written] = await tx
    .update(deliveries)
    .set({ transport, lastErrorCode: claimDeliveryCodes.authorized })
    .where(
      and(
        underLease(row),
        dispatchMarker(false),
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
    .where(and(underLease(row), dispatchMarker(authorized), stale ? isStale() : undefined))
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
    const transition = failureTransition(row, result, transport, configured);
    unknown = transition.unknown;
    state = transition.retry ? 'queued' : 'failed';
    fields = {
      lastErrorCode: unknown ? claimDeliveryCodes.unknown : result.code,
      transport: transition.transport,
      avoidTransport: transition.avoidTransport,
    };
    if (transition.retry) {
      fields.nextAttemptAt = sql`clock_timestamp() + interval '1 millisecond' * ${transition.delayMs}`;
    }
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
  if (finishedState !== 'failed') return finishedState;
  if (unknown) return 'unconfirmed';
  const failureCode = 'ok' in result && !result.ok ? result.code : undefined;
  if (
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
  await recordDeliveryAudit(tx, row, 'notification.delivery_failed', { code: failureCode });
  return finishedState;
}
