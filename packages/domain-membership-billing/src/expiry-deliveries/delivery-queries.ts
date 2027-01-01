import { currentMemberPredicate } from '@interdomestik/domain-communications/recipient-locale';
import {
  and,
  eq,
  isNull,
  membershipRenewalNotices as notices,
  sql,
  subscriptions,
  user,
  type TenantTransaction,
} from '@interdomestik/database';

import { lastCoveredDay, skopjeDate } from '../port/calendar';
import { renewalNoticeEnabledInTx } from '../renewal-notices/switch';
import { parseTimestamp } from '../sponsor-coverage/resolve';
import type {
  ExpiryDeliveryKey,
  ExpiryDeliveryRecord,
  ExpiryDeliveryState,
  ExpirySaveContext,
  ExpirySaved,
} from './types';

/**
 * The delivery queries of the membership renewal notice (WP-14). The "period id" of the
 * expiry worker is the notice row id; each row is one member and one membership period.
 *
 * The lease token is a capability the runtime role writes but cannot read: the worker projects only
 * the columns it needs, never filters or returns the token, and presents the token of the claim it
 * acts on in the write-only `finish_lease` column. The database compares it with the stored token,
 * requires the lease to be live, and never stores the proof. It also stamps every time itself.
 */
export function gateInTx(tx: TenantTransaction, tenantId: string): Promise<boolean> {
  return renewalNoticeEnabledInTx(tx, tenantId);
}

const toMs = (value: string | null): number | null =>
  value === null ? null : parseTimestamp(value).getTime();

/** The last covered day has not passed, read when the statement runs, not when it began to wait. */
const lastDayNotPassed = () =>
  sql`(clock_timestamp() at time zone 'Europe/Skopje')::date <= ${notices.periodEnd}`;

const CLOCK = sql<string>`floor(extract(epoch from statement_timestamp()) * 1000)::text`;

type SubscriptionFacts = {
  status: string | null;
  provider: string | null;
  currentPeriodEnd: Date | null;
  cancelAtPeriodEnd: boolean | null;
  canceledAt: Date | null;
};

type NoticeFacts = { periodEnd: string; clock: string };

/** Why a notice is no longer true, checked in a fixed order; `null` when it still is. */
function skipReason(subscription: SubscriptionFacts | undefined, notice: NoticeFacts) {
  if (!subscription) return 'source_missing';
  if (subscription.provider === 'group_sponsor') return 'sponsor_coverage';
  if (subscription.status !== 'active' && subscription.status !== 'trialing') return 'not_active';
  if (subscription.cancelAtPeriodEnd === true || subscription.canceledAt !== null) {
    return 'cancelled';
  }
  const end = subscription.currentPeriodEnd;
  if (!end || lastCoveredDay(end) !== notice.periodEnd) return 'period_changed';
  const clock = Number(notice.clock);
  if (end.getTime() <= clock) return 'period_ended';
  // An older end at a clock time leaves some hours of access after the last covered day. The notice
  // names that day, so it is no longer sent once the day has passed by the database clock.
  if (skopjeDate(new Date(clock)) > notice.periodEnd) return 'period_ended';
  return null;
}

/** Records the skip under the notice lock, only for a live notice without an authorization. */
async function skipLiveNotice(
  tx: TenantTransaction,
  { tenantId, periodId }: ExpiryDeliveryKey,
  notice: { state: typeof notices.$inferSelect.state; authorizedAt: string | null },
  reason: string
) {
  const live = notice.state === 'queued' || notice.state === 'claimed';
  if (!live || notice.authorizedAt !== null) return;
  await tx
    .update(notices)
    .set({ state: 'skipped', leaseToken: null, leaseUntil: null, lastErrorCode: reason })
    .where(
      and(
        eq(notices.tenantId, tenantId),
        eq(notices.id, periodId),
        eq(notices.state, notice.state),
        isNull(notices.authorizedAt)
      )
    );
}

/**
 * Locks the notice row first (the order every worker uses), then the member's user row, then the
 * subscription, and checks that the notice is still true: the period it names is still the current
 * one, its last covered day has not passed by the database clock, and the member did not cancel.
 * When it is not, the notice is recorded as skipped under that lock, only if it is still live and
 * has no authorization (the guard also refuses anything else); a notice another worker already
 * authorized or finished is left exactly as it is.
 */
export async function lockEligiblePeriodInTx(
  tx: TenantTransaction,
  { tenantId, periodId }: ExpiryDeliveryKey
): Promise<{ memberId: string | null; periodEnd: string; memberReturned?: boolean } | null> {
  const [notice] = await tx
    .select({
      state: notices.state,
      memberUserId: notices.memberUserId,
      subscriptionId: notices.subscriptionId,
      periodEnd: notices.periodEnd,
      authorizedAt: notices.authorizedAt,
      clock: CLOCK,
    })
    .from(notices)
    .where(and(eq(notices.tenantId, tenantId), eq(notices.id, periodId)))
    .for('update');
  if (!notice?.subscriptionId) return null;
  // The user before the subscription, as an agent change updates them; the other way round the two
  // deadlock. By the condition of the verified recipient: someone who is no longer a member is not
  // waited for. Nobody locked here is a missing recipient, so the row is never first locked later.
  const currentMember = currentMemberPredicate(tenantId, notice.memberUserId);
  const [member] = await tx.select({ id: user.id }).from(user).where(currentMember).for('share');
  const [subscription] = await tx
    .select({
      status: subscriptions.status,
      provider: subscriptions.provider,
      currentPeriodEnd: subscriptions.currentPeriodEnd,
      cancelAtPeriodEnd: subscriptions.cancelAtPeriodEnd,
      canceledAt: subscriptions.canceledAt,
    })
    .from(subscriptions)
    .where(
      and(
        eq(subscriptions.tenantId, tenantId),
        eq(subscriptions.id, notice.subscriptionId),
        eq(subscriptions.userId, notice.memberUserId)
      )
    )
    .for('share');
  const reason = skipReason(subscription, notice);
  if (reason !== null) {
    await skipLiveNotice(tx, { tenantId, periodId }, notice, reason);
    return null;
  }
  if (member) return { memberId: member.id, periodEnd: notice.periodEnd };
  // Never a lock here: asking for the user row after the subscription is the deadlock with an agent
  // change. This look only tells a claim that the person came back during the wait.
  const [returned] = await tx.select({ id: user.id }).from(user).where(currentMember);
  return { memberId: null, periodEnd: notice.periodEnd, memberReturned: returned !== undefined };
}

export async function lockDeliveryInTx(
  tx: TenantTransaction,
  { tenantId, periodId }: ExpiryDeliveryKey
): Promise<ExpiryDeliveryRecord | null> {
  // The row and the database clock in one locked read; only the columns the worker needs. The
  // lease token is not among them: the runtime role has no SELECT on it.
  const [row] = await tx
    .select({
      id: notices.id,
      state: notices.state,
      attempts: notices.attempts,
      code: notices.lastErrorCode,
      clock: CLOCK,
      nextAttemptAt: notices.nextAttemptAt,
      terminalAt: notices.terminalAt,
      leaseUntil: notices.leaseUntil,
      authorizedAt: notices.authorizedAt,
      transportDeadline: notices.transportDeadline,
    })
    .from(notices)
    .where(and(eq(notices.tenantId, tenantId), eq(notices.id, periodId)))
    .for('update');
  if (!row) return null;
  const leaseUntil = toMs(row.leaseUntil);
  const authorizedAt = toMs(row.authorizedAt);
  const transportDeadline = toMs(row.transportDeadline);
  return {
    tenantId,
    periodId,
    // The provider idempotency key of every handoff: the notice id, the same for every attempt.
    reference: row.id,
    clock: Number(row.clock),
    metadata: {
      state: row.state,
      attempts: row.attempts,
      nextAttemptAt: row.state === 'queued' ? toMs(row.nextAttemptAt) : null,
      terminalAt: toMs(row.terminalAt),
      lease: leaseUntil === null ? null : { token: null, expiresAt: leaseUntil },
      authorization:
        authorizedAt !== null && transportDeadline !== null
          ? { leaseToken: null, authorizedAt, transportDeadline }
          : null,
      code: row.code,
    },
  };
}

const iso = (value: number | null): string | null =>
  value === null ? null : new Date(value).toISOString();

/**
 * Updates the locked row, presenting the lease token of the claim the caller acts on. A claim and an
 * authorization are written only while the last covered day has not passed: the earlier check may
 * have waited for a lock across midnight. The next run then records the skip. It returns the
 * stored result (the authorization time is the database's), or `null` when nothing changed. A
 * transition the database refuses raises (SQLSTATE 23514) and aborts the transaction.
 */
export async function saveDeliveryInTx(
  tx: TenantTransaction,
  locked: ExpiryDeliveryRecord,
  next: ExpiryDeliveryState,
  context: ExpirySaveContext
): Promise<ExpirySaved | null> {
  const before = locked.metadata;
  // The proof of the live lease: needed to act on a claim, never stored, never readable.
  const proof =
    before.state === 'claimed' && context.leaseToken !== null
      ? { finishLease: context.leaseToken }
      : {};
  let leaseChange: { leaseToken?: string | null; leaseUntil?: string | null } = {};
  if (next.lease === null) leaseChange = { leaseToken: null, leaseUntil: null };
  else if (next.lease.token !== null) {
    leaseChange = { leaseToken: next.lease.token, leaseUntil: iso(next.lease.expiresAt) };
  }
  // An authorization already stored keeps its exact times; a new one is stamped by the database.
  const authorizationChange =
    before.authorization !== null && next.authorization !== null
      ? {}
      : {
          authorizedAt: iso(next.authorization?.authorizedAt ?? null),
          transportDeadline: iso(next.authorization?.transportDeadline ?? null),
        };
  // Every other write (a release, a failure, an outcome) is still recorded after that day.
  const startsOrAuthorizes = next.state === 'claimed' && before.authorization === null;
  // The frozen 0124 guard accepts the legacy SMTP code for both pre-acceptance cases.
  const storedCode = next.code === 'smtp_unreachable' ? 'smtp_pre_acceptance' : next.code;
  const [updated] = await tx
    .update(notices)
    .set({
      ...proof,
      ...leaseChange,
      ...authorizationChange,
      state: next.state,
      attempts: next.attempts,
      ...(next.nextAttemptAt === null ? {} : { nextAttemptAt: iso(next.nextAttemptAt) as string }),
      terminalAt: iso(next.terminalAt),
      lastErrorCode: storedCode,
    })
    .where(
      and(
        eq(notices.tenantId, locked.tenantId),
        eq(notices.id, locked.periodId),
        eq(notices.state, before.state),
        eq(notices.attempts, before.attempts),
        startsOrAuthorizes ? lastDayNotPassed() : undefined
      )
    )
    .returning({
      authorizedAt: notices.authorizedAt,
      transportDeadline: notices.transportDeadline,
      clock: sql<string>`(extract(epoch from statement_timestamp()) * 1000)::text`,
    });
  if (!updated) return null;
  const authorizedAt = toMs(updated.authorizedAt);
  const transportDeadline = toMs(updated.transportDeadline);
  return {
    clock: Number(updated.clock),
    state: {
      ...next,
      code: storedCode,
      authorization:
        authorizedAt !== null && transportDeadline !== null
          ? { leaseToken: context.leaseToken, authorizedAt, transportDeadline }
          : null,
    },
  };
}
