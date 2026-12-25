import {
  and,
  asc,
  eq,
  isNull,
  membershipRenewalNotices as notices,
  or,
  sql,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { renderMembershipRenewalMail } from '@interdomestik/domain-communications/membership-renewal-mail';
import { lt, lte } from 'drizzle-orm';

import { createExpiryDeliveryWorker, type ExpiryDeliveryOptions } from '../expiry-deliveries';
import { INITIAL_BACKOFF_MS } from '../expiry-deliveries/support';
import { queueMembershipRenewalNotices } from './queue';

export const RENEWAL_BATCH_LIMIT = 50;

type RecipientLocale = Parameters<ExpiryDeliveryOptions['render']>[1]['locale'];

export type RenewalNoticeJobDeps = {
  transport: ExpiryDeliveryOptions['transport'];
  timeoutMs: number;
  finishReserveMs: number;
  now?: () => number;
  supportEmail: string;
  /** Formats a calendar date for the member's locale (the shared date helper of the caller). */
  formatDate: (date: Date, locale: RecipientLocale) => string;
  renewUrl: (locale: RecipientLocale) => string;
  /** Receives the error behind a step that the summary names only by its code. */
  reportError?: (error: unknown) => void;
};

export type RenewalRunSummary = {
  disabled: boolean;
  queued: number;
  sent: number;
  /** Notices closed without a send (no longer true) or not due: informational. */
  skipped: number;
  /**
   * Notices whose provider answer is stored and waits for reconciliation; their state and code
   * stay on the notice row. A notice another run is still sending (no stored outcome) is not
   * counted: it is that run's step.
   */
  held: number;
  failed: number;
  /** The time budget ended before every due notice was tried: another run must continue. */
  deferred: boolean;
  /** Each failed step with its stored cause; also stored on the notice row. */
  failures: { noticeId: string; code: string }[];
};

type DueNotice = { id: string; periodEnd: string; nextAttemptAt: string };

/** One page of the due and the abandoned notices, oldest first, after the last one tried. */
function selectDueNotices(
  authority: TenantAuthority,
  tenantId: string,
  limit: number,
  after?: DueNotice
): Promise<DueNotice[]> {
  // Due and abandoned are judged by the database clock, the one that stamps the rows.
  return withTenantAuthority(authority, tx =>
    tx
      .select({
        id: notices.id,
        periodEnd: notices.periodEnd,
        nextAttemptAt: notices.nextAttemptAt,
      })
      .from(notices)
      .where(
        and(
          eq(notices.tenantId, tenantId),
          after
            ? sql`(${notices.nextAttemptAt}, ${notices.id}) > (${after.nextAttemptAt}::timestamptz, ${after.id})`
            : undefined,
          or(
            and(eq(notices.state, 'queued'), lte(notices.nextAttemptAt, sql`now()`)),
            // An authorized, unfinished notice has an unknown provider outcome: it waits for
            // reconciliation and never occupies the ordinary batch.
            and(
              eq(notices.state, 'claimed'),
              lt(notices.leaseUntil, sql`now()`),
              isNull(notices.authorizedAt)
            )
          )
        )
      )
      .orderBy(asc(notices.nextAttemptAt), asc(notices.id))
      .limit(limit)
  );
}

type Worker = ReturnType<typeof createExpiryDeliveryWorker>;

/**
 * Runs the steps one after the other, never concurrently: each notice takes row locks and makes
 * one provider call, and a run must not interleave its own sends.
 */
function inSequence<T>(items: readonly T[], step: (item: T) => Promise<void>): Promise<void> {
  return items.reduce<Promise<void>>(
    (chain, item) => chain.then(() => step(item)),
    Promise.resolve()
  );
}

/** Classifies a refused claim into the summary; `lease_unavailable` and in-flight are informational. */
function countRefusedClaim(summary: RenewalRunSummary, noticeId: string, code: string) {
  if (code === 'lease_unavailable' || code === 'authorization_in_flight') return;
  if (code === 'period_unavailable' || code === 'gate_closed') summary.skipped += 1;
  else if (code === 'reconciliation_required') summary.held += 1;
  else {
    summary.failed += 1;
    summary.failures.push({ noticeId, code });
  }
}

async function deliverNotice(
  worker: Worker,
  authority: TenantAuthority,
  noticeId: string,
  summary: RenewalRunSummary
) {
  const claim = await worker.claim(authority, noticeId);
  if (!claim.ok) return countRefusedClaim(summary, noticeId, claim.code);
  const result = await worker.dispatch(authority, claim.claim);
  if (result.ok) {
    summary.sent += 1;
  } else if ('held' in result && result.held) {
    // The worker stored the outcome on an authorized notice: it stays held for reconciliation.
    // A refusal before authorization (even with the same code) is a failed step instead.
    summary.held += 1;
  } else {
    summary.failed += 1;
    summary.failures.push({ noticeId, code: result.code });
  }
}

type Delivery = {
  authority: TenantAuthority;
  deps: RenewalNoticeJobDeps;
  summary: RenewalRunSummary;
  /** True while one more notice can be claimed, sent and finished within the budget. */
  hasTime: () => boolean;
};

async function deliverPage(page: readonly DueNotice[], delivery: Delivery) {
  const { authority, deps, summary, hasTime } = delivery;
  // `date` columns default to mode 'string': periodEnd is already a YYYY-MM-DD string.
  const endDates = new Map<string, string>(page.map(row => [row.id, row.periodEnd]));
  const worker = createExpiryDeliveryWorker({
    transport: deps.transport,
    timeoutMs: deps.timeoutMs,
    finishReserveMs: deps.finishReserveMs,
    reportError: deps.reportError,
    render: (noticeId, recipient) => {
      const end = endDates.get(noticeId);
      if (!end) throw new Error('renewal_notice_end_missing');
      return renderMembershipRenewalMail({
        locale: recipient.locale,
        endDate: deps.formatDate(new Date(`${end}T12:00:00.000Z`), recipient.locale),
        renewUrl: deps.renewUrl(recipient.locale),
        supportEmail: deps.supportEmail,
      });
    },
  });
  await inSequence(page, ({ id }) => {
    if (hasTime()) return deliverNotice(worker, authority, id, summary);
    summary.deferred = true;
    return Promise.resolve();
  });
}

/**
 * The membership renewal notice job for one tenant: queue, then deliver the due and the
 * abandoned notices one by one through the lease worker. Nothing is queued or sent unless the
 * tenant switch is enabled (R-11). Without a `budgetMs` it tries one page of `limit` notices; with
 * one it goes on, page after page, until every due notice was tried once or the time is used up.
 */
export async function runMembershipRenewalNotices(
  authority: TenantAuthority,
  deps: RenewalNoticeJobDeps,
  options: { limit?: number; budgetMs?: number } = {}
): Promise<RenewalRunSummary> {
  const { tenantId } = readTenantAuthority(authority);
  const { limit = RENEWAL_BATCH_LIMIT, budgetMs } = options;
  if (!Number.isSafeInteger(limit) || limit < 1) throw new RangeError('Invalid page size');
  // A notice that failed in this run becomes due again after the first delay, behind the cursor.
  if (budgetMs !== undefined && (Number.isNaN(budgetMs) || budgetMs >= INITIAL_BACKOFF_MS)) {
    throw new RangeError('The time budget must end before the first retry');
  }
  const startedAt = performance.now();
  const reserveMs = deps.timeoutMs + deps.finishReserveMs;
  const hasTime = () =>
    budgetMs === undefined || performance.now() - startedAt + reserveMs <= budgetMs;
  const now = new Date((deps.now ?? Date.now)());
  const summary: RenewalRunSummary = {
    disabled: false,
    queued: 0,
    sent: 0,
    skipped: 0,
    held: 0,
    failed: 0,
    deferred: false,
    failures: [],
  };
  const queued = await queueMembershipRenewalNotices(authority, now);
  if (queued.disabled) return { ...summary, disabled: true };
  summary.queued = queued.queued;

  async function deliverFrom(after?: DueNotice): Promise<void> {
    if (after && !hasTime()) {
      summary.deferred = true;
      return;
    }
    const page = await selectDueNotices(authority, tenantId, limit, after);
    await deliverPage(page, { authority, deps, summary, hasTime });
    if (budgetMs === undefined || summary.deferred || page.length < limit) return;
    return deliverFrom(page.at(-1));
  }
  await deliverFrom();
  return summary;
}
