import type { TenantTransaction } from '@interdomestik/database';
import { provesNotAccepted } from '@interdomestik/database/constants';
import { auditLog, notificationDeliveries as deliveries } from '@interdomestik/database/schema';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { claimDeliveryCodes } from './transport';
import type { ClaimedDelivery, Delivery } from './types';

type ClaimResult =
  | { status: 'claimed'; row: ClaimedDelivery }
  | { status: 'failed' | 'unconfirmed'; id: string; code: string };

export async function recordDeliveryAudit(
  tx: TenantTransaction,
  row: Pick<Delivery, 'id' | 'kind' | 'tenantId'>,
  action: 'notification.delivery_failed' | 'notification.delivery_redriven',
  extras: { code?: string; actorId?: string; actorRole?: string; disposition?: 'unconfirmed' }
) {
  await tx.insert(auditLog).values({
    id: randomUUID(),
    tenantId: row.tenantId,
    action,
    entityType: 'notification_delivery',
    entityId: row.id,
    actorId: extras.actorId,
    actorRole: extras.actorRole,
    metadata: {
      kind: row.kind,
      ...(extras.code && { code: extras.code }),
      ...(extras.disposition && { disposition: extras.disposition }),
    },
  });
}

function terminalClaimCode(row: Delivery) {
  if (row.state === 'claimed' && row.lastErrorCode === claimDeliveryCodes.authorized) {
    return claimDeliveryCodes.missing;
  }
  const proven = provesNotAccepted(row.lastErrorCode);
  const noDispatch = row.lastErrorCode === null && (row.state === 'claimed' || row.attempts === 0);
  if (!proven && !noDispatch) return claimDeliveryCodes.unknown;
  return row.attempts >= 8 ? 'lease_expired' : null;
}

export async function claimNotificationDelivery(
  tx: TenantTransaction,
  tenantId: string,
  ids?: readonly string[]
): Promise<ClaimResult | null> {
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
  const code = terminalClaimCode(row);
  if (code) {
    const status = provesNotAccepted(code) ? 'failed' : 'unconfirmed';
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
    await recordDeliveryAudit(tx, row, 'notification.delivery_failed', {
      code,
      disposition: status === 'unconfirmed' ? status : undefined,
    });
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
  return { status: 'claimed', row: { ...claimed, leaseUntil: claimed.leaseUntil } };
}
