import { insertDeliveryOutcomeReservation, type TenantTransaction } from '@interdomestik/database';
import { auditLog, notificationDeliveryOutcomes as outcomes } from '@interdomestik/database/schema';
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { accessTenant, deliveryRanks, type DeliveryPage } from './delivery-list';

type Outcome = typeof outcomes.$inferSelect;
type Identity = Pick<Outcome, 'id' | 'kind' | 'channel'>;
type Cause = NonNullable<Outcome['causeCode']>;
type FailureCause = Exclude<
  Cause,
  'recipient_ineligible' | 'suppressed' | 'expired' | 'acceptance_unknown' | 'finish_missing'
>;
type Finish =
  | { state: 'sent'; causeCode: null }
  | { state: 'failed'; causeCode: FailureCause }
  | { state: 'skipped'; causeCode: 'recipient_ineligible' | 'suppressed' | 'expired' }
  | { state: 'unconfirmed'; causeCode: 'acceptance_unknown' | 'finish_missing' };

const byId = (id: string) => and(eq(outcomes.tenantId, accessTenant), eq(outcomes.id, id));

export async function readDeliveryOutcome(tx: TenantTransaction, id: string) {
  const [row] = await tx
    .select({
      id: outcomes.id,
      kind: outcomes.kind,
      channel: outcomes.channel,
      state: outcomes.state,
      causeCode: outcomes.causeCode,
      attempts: outcomes.attempts,
      createdAt: outcomes.createdAt,
      updatedAt: outcomes.updatedAt,
      finishedAt: outcomes.finishedAt,
    })
    .from(outcomes)
    .where(and(eq(outcomes.tenantId, accessTenant), eq(outcomes.id, id)));
  return row;
}

export async function hasHeldActivationResend(
  tx: TenantTransaction,
  memberId: string,
  action: string
) {
  const [held] = await tx
    .select({ id: auditLog.id })
    .from(auditLog)
    .leftJoin(
      outcomes,
      and(
        eq(outcomes.tenantId, accessTenant),
        eq(outcomes.kind, 'activation'),
        eq(outcomes.channel, 'email'),
        sql`${outcomes.id}::text = ${auditLog.metadata}->>'outcomeId'`
      )
    )
    .where(
      and(
        eq(auditLog.tenantId, accessTenant),
        eq(auditLog.action, action),
        eq(auditLog.entityType, 'payment_attempt'),
        sql`${auditLog.metadata}->>'memberId' = ${memberId} and ${auditLog.metadata}->>'outcomeTracked' = 'true'`,
        or(isNull(outcomes.id), inArray(outcomes.state, ['reserved', 'dispatching', 'unconfirmed']))
      )
    )
    .limit(1);
  return !!held;
}

const reservations = new WeakMap<object, Pick<Outcome, 'id' | 'tenantId' | 'createdAt'>>();

export function hasBoundDeliveryReservation(
  reservation: Identity,
  binding: Pick<Outcome, 'tenantId' | 'id' | 'kind' | 'channel'>
): boolean {
  const proof = reservations.get(reservation);
  return (
    proof?.tenantId === binding.tenantId &&
    proof.id === binding.id &&
    reservation.kind === binding.kind &&
    reservation.channel === binding.channel
  );
}

export async function reserveDeliveryOutcome(tx: TenantTransaction, identity: Identity) {
  const { id, kind, channel } = identity;
  const inserted = await insertDeliveryOutcomeReservation(tx, { id, kind, channel });
  if (inserted) {
    const { tenantId, ...outcome } = inserted;
    const reservation = Object.freeze({ id, kind, channel });
    reservations.set(reservation, { id, tenantId, createdAt: outcome.createdAt });
    return { inserted: true as const, outcome, reservation };
  }
  const outcome = await readDeliveryOutcome(tx, id);
  if (outcome?.kind !== kind || outcome.channel !== channel) {
    throw new Error('Delivery outcome identity conflict');
  }
  return { inserted: false as const, outcome };
}

export async function authorizeDeliveryOutcome(
  tx: TenantTransaction,
  reservation: Identity,
  sourceExpiresAt: string
) {
  const proof = reservations.get(reservation);
  if (!proof) throw new Error('Missing delivery reservation');
  const reserved = and(
    byId(proof.id),
    eq(outcomes.tenantId, proof.tenantId),
    eq(outcomes.createdAt, proof.createdAt),
    eq(outcomes.channel, 'email'),
    eq(outcomes.state, 'reserved')
  );
  const [locked] = await tx
    .select({ id: outcomes.id })
    .from(outcomes)
    .where(reserved)
    .for('update');
  if (!locked) return undefined;
  const leaseToken = randomUUID();
  const [authorized] = await tx
    .update(outcomes)
    .set({ state: 'dispatching', leaseToken })
    .where(
      and(
        reserved,
        sql`clock_timestamp() < least(${sourceExpiresAt}::timestamptz, ${outcomes.createdAt} + interval '5 minutes')`
      )
    )
    .returning({ id: outcomes.id, authorizedAt: outcomes.updatedAt });
  return authorized && { ...authorized, leaseToken };
}

export async function finishDeliveryOutcome(
  tx: TenantTransaction,
  id: string,
  result: Finish,
  leaseToken?: string
) {
  const finished = await updateDeliveryOutcome(tx, id, result, leaseToken);
  if (!finished) return undefined;
  const { tenantId, ...outcome } = finished;
  if (outcome.state !== 'sent') {
    await tx.insert(auditLog).values({
      id: randomUUID(),
      tenantId,
      action: 'notification.delivery_failed',
      entityType: 'notification_delivery',
      entityId: outcome.id,
      metadata: {
        kind: outcome.kind,
        channel: outcome.channel,
        state: outcome.state,
        code: outcome.causeCode,
      },
    });
  }
  return outcome;
}

// The restricted auth delivery store has no audit-log access.
export async function updateDeliveryOutcome(
  tx: TenantTransaction,
  id: string,
  result: Finish,
  leaseToken?: string
) {
  const [finished] = await tx
    .update(outcomes)
    .set({ state: result.state, causeCode: result.causeCode, finishLease: leaseToken ?? null })
    .where(
      and(
        byId(id),
        eq(
          outcomes.state,
          leaseToken || result.state === 'unconfirmed' ? 'dispatching' : 'reserved'
        )
      )
    )
    .returning({
      tenantId: outcomes.tenantId,
      id: outcomes.id,
      kind: outcomes.kind,
      channel: outcomes.channel,
      state: outcomes.state,
      causeCode: outcomes.causeCode,
      attempts: outcomes.attempts,
      createdAt: outcomes.createdAt,
      updatedAt: outcomes.updatedAt,
      finishedAt: outcomes.finishedAt,
    });
  return finished;
}

export async function projectDeliveryOutcomes(tx: TenantTransaction, page: DeliveryPage) {
  const rank = deliveryRanks.outcome;
  const { cursor, status } = page;
  const rows = await tx
    .select({
      id: outcomes.id,
      kind: outcomes.kind,
      channel: outcomes.channel,
      attempts: outcomes.attempts,
      createdAt: sql<string>`to_char(${outcomes.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      terminalAt: outcomes.finishedAt,
      state: outcomes.state,
      cause: outcomes.causeCode,
    })
    .from(outcomes)
    .where(
      and(
        eq(outcomes.tenantId, accessTenant),
        or(
          eq(outcomes.state, status),
          status === 'unconfirmed'
            ? or(
                and(
                  eq(outcomes.state, 'reserved'),
                  sql`${outcomes.createdAt} + interval '5 minutes' <= statement_timestamp()`
                ),
                and(
                  eq(outcomes.state, 'dispatching'),
                  sql`${outcomes.updatedAt} + interval '2 minutes' <= statement_timestamp()`
                )
              )
            : undefined
        ),
        cursor &&
          or(
            lt(outcomes.createdAt, cursor.createdAt),
            rank < cursor.rank ? eq(outcomes.createdAt, cursor.createdAt) : undefined,
            rank === cursor.rank
              ? and(
                  eq(outcomes.createdAt, cursor.createdAt),
                  sql`(${outcomes.id}::text) COLLATE "C" < ${cursor.id}`
                )
              : undefined
          )
      )
    )
    .orderBy(desc(outcomes.createdAt), desc(sql`(${outcomes.id}::text) COLLATE "C"`))
    .limit(page.limit + 1);
  return rows.map(({ state, cause, ...row }) => ({
    ...row,
    rank,
    claimId: null,
    redrive: false,
    cause: projectedCause(state, cause),
  }));
}

function projectedCause(state: Outcome['state'], cause: Outcome['causeCode']) {
  if (state === 'reserved' || state === 'dispatching') return 'finish_missing';
  if (cause === null || cause === 'suppressed' || cause === 'expired') return 'acceptance_unknown';
  return cause;
}
