import {
  PROVEN_NOT_ACCEPTED,
  type ProvenNotAccepted,
} from '@interdomestik/domain-communications/types';
import { z } from 'zod';

import type { NoticeObligation } from './period-plan';

/** The stored facts of one notice; every time is epoch milliseconds of the database clock. */
export type RecoverableNotice = Readonly<{
  id: string;
  state: NoticeObligation['state'];
  authorizedAt: number | null;
  transportDeadline: number | null;
  leaseUntil: number | null;
  lastErrorCode: string | null;
}>;

/** What a caller knows about the send. Evidence, never a result: the decision derives that. */
export type DeliveryEvidence =
  | Readonly<{ kind: 'accepted'; noticeId: string; providerMessageId: string }>
  /** The refusal or failure stored on the notice row itself. */
  | Readonly<{ kind: 'not_accepted'; noticeId: string; basis: 'stored_record' }>
  | Readonly<{
      kind: 'not_accepted';
      noticeId: string;
      basis: 'provider_status' | 'mail_log';
      reference: string;
    }>
  | Readonly<{ kind: 'ambiguous' }>;

/** The caller proves that the administrator's session is live; this contract cannot. */
export type RecoveryReporter =
  | Readonly<{ kind: 'scheduled_worker' }>
  | Readonly<{ kind: 'tenant_admin'; userId: string; evidenceRef: string; reason: string }>;

export type HeldCode =
  | 'not_recoverable'
  | 'still_in_flight'
  | 'ambiguous'
  | 'evidence_mismatch'
  | 'report_incomplete'
  | 'no_definite_refusal'
  | 'administrator_required';

/** `sent` is final. `skipped` frees the member's day for the next normal run. `held`: no change. */
export type RecoveryDecision =
  Readonly<{ to: 'sent' | 'skipped' }> | Readonly<{ to: 'held'; code: HeldCode }>;

// Select the codes accepted by the frozen 0124 renewal guard for each stage.
function renewalProofScope(code: ProvenNotAccepted) {
  switch (code) {
    case 'resend_rejected':
    case 'resend_pre_acceptance':
    case 'smtp_pre_acceptance':
    case 'email_suppressed':
    case 'email_unconfigured':
    case 'transport_deadline_elapsed':
    case 'render_failed':
      return 'authorized';
    case 'recipient_missing':
    case 'recipient_unverified':
    case 'recipient_locale_unavailable':
    case 'recipient_changed':
    case 'lease_expired':
      return 'before_authorization';
    default:
      return null;
  }
}

export const definiteAuthorizedRenewalFailureCodes: readonly string[] = PROVEN_NOT_ACCEPTED.filter(
  code => renewalProofScope(code) === 'authorized'
);

export const definiteRenewalFailureCodes: readonly string[] = PROVEN_NOT_ACCEPTED.filter(
  code => renewalProofScope(code) !== null
);

const held = (code: HeldCode): RecoveryDecision => ({ to: 'held', code });
const blank = (value: string) => value.trim() === '';

function inFlight(notice: RecoverableNotice, databaseNow: number): boolean {
  // Asked as "is it over?", so that a missing time keeps the notice held. Text would compare as
  // text and a boolean as 0 or 1, so only finite numbers are compared.
  return ![notice.authorizedAt, notice.leaseUntil, notice.transportDeadline].every(
    time => time !== null && Number.isFinite(time) && databaseNow > time
  );
}

/** The stored facts prove that nothing was accepted. Facts that contradict each other do not. */
function definitelyRefused(notice: RecoverableNotice): boolean {
  const { state, authorizedAt, transportDeadline, leaseUntil, lastErrorCode } = notice;
  if (lastErrorCode === null) return false;
  if (state !== 'failed') return definiteAuthorizedRenewalFailureCodes.includes(lastErrorCode);
  // A notice fails only before authorization, and the guard then clears all three times.
  const cleared = [authorizedAt, transportDeadline, leaseUntil].every(time => time === null);
  return cleared && definiteRenewalFailureCodes.includes(lastErrorCode);
}

function evidenceProblem(notice: RecoverableNotice, evidence: DeliveryEvidence): HeldCode | null {
  if (evidence.kind === 'ambiguous') return 'ambiguous';
  if (evidence.noticeId !== notice.id) return 'evidence_mismatch';
  if (evidence.kind === 'accepted') {
    return blank(evidence.providerMessageId) ? 'evidence_mismatch' : null;
  }
  if (evidence.basis !== 'stored_record') {
    return blank(evidence.reference) ? 'evidence_mismatch' : null;
  }
  return definitelyRefused(notice) ? null : 'no_definite_refusal';
}

/**
 * The recovery contract (design B5b). The database function takes the same decision again under
 * the row lock and audits it; nothing here sends or writes.
 *
 * - accepted: `sent`, by the scheduled worker or an administrator;
 * - not accepted: `skipped`, by an administrator only;
 * - ambiguous, a timeout or no answer: held, for as long as it takes.
 */
export function decideNoticeRecovery(
  input: Readonly<{
    notice: RecoverableNotice;
    evidence: DeliveryEvidence;
    reporter: RecoveryReporter;
    databaseNow: number;
  }>
): RecoveryDecision {
  const { notice, evidence, reporter, databaseNow } = input;
  const failedOnRecord =
    notice.state === 'failed' &&
    evidence.kind === 'not_accepted' &&
    evidence.basis === 'stored_record';
  const authorized = notice.state === 'claimed' && notice.authorizedAt !== null;
  if (!authorized && !failedOnRecord) return held('not_recoverable');
  // Without a readable database time nothing is known to be over.
  if (!Number.isFinite(databaseNow)) return held('still_in_flight');
  if (authorized && inFlight(notice, databaseNow)) return held('still_in_flight');

  const problem = evidenceProblem(notice, evidence);
  if (problem) return held(problem);
  if (reporter.kind === 'tenant_admin') {
    const { userId, evidenceRef, reason } = reporter;
    if ([userId, evidenceRef, reason].some(blank)) return held('report_incomplete');
  }
  if (evidence.kind === 'accepted') return { to: 'sent' };
  return reporter.kind === 'tenant_admin' ? { to: 'skipped' } : held('administrator_required');
}

/**
 * Asks the mail provider what became of one notice. The notice id is the idempotency reference
 * the send carried. An adapter answers `not_accepted` only when the provider says so: "not found"
 * is `unknown`, because a provider may forget or lag. The answer is parsed here, never trusted.
 */
export interface ProviderStatusLookup {
  findByNoticeId(noticeId: string, signal: AbortSignal): Promise<unknown>;
}

const reference = z.string().trim().min(1);
/** Strict for every status: an answer with a field it should not have contradicts itself. */
const providerStatus = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('accepted'), noticeId: reference, messageId: reference }),
  z.strictObject({ status: z.literal('not_accepted'), noticeId: reference, reference }),
  z.strictObject({ status: z.literal('unknown') }),
]);

/** The answer an adapter must give; anything else counts as ambiguous. */
export type ProviderNoticeStatus = z.infer<typeof providerStatus>;

const AMBIGUOUS: DeliveryEvidence = { kind: 'ambiguous' };

function toEvidence(answer: unknown, noticeId: string): DeliveryEvidence {
  const parsed = providerStatus.safeParse(answer);
  if (!parsed.success || parsed.data.status === 'unknown') return AMBIGUOUS;
  const status = parsed.data;
  if (status.noticeId !== noticeId) return AMBIGUOUS;
  return status.status === 'accepted'
    ? { kind: 'accepted', noticeId, providerMessageId: status.messageId }
    : {
        kind: 'not_accepted',
        noticeId,
        basis: 'provider_status',
        reference: status.reference,
      };
}

/**
 * One lookup within the time limit. A failure or a timeout is ambiguous, never a refusal. An answer
 * after the limit is discarded, whatever it says. Without a finite limit nothing is asked.
 */
export async function readProviderEvidence(
  lookup: ProviderStatusLookup,
  noticeId: string,
  timeoutMs: number
): Promise<DeliveryEvidence> {
  if (!Number.isFinite(timeoutMs)) return AMBIGUOUS;
  const controller = new AbortController();
  const startedAt = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<undefined>(resolve => {
    timer = setTimeout(() => {
      // Settled first: an abort listener may answer at once and must not win the race.
      resolve(undefined);
      controller.abort();
    }, timeoutMs);
  });
  try {
    const answer = await Promise.race([
      lookup.findByNoticeId(noticeId, controller.signal),
      timeout,
    ]);
    // A blocked process can deliver a late answer before the timer fires.
    if (performance.now() - startedAt >= timeoutMs) return AMBIGUOUS;
    return toEvidence(answer, noticeId);
  } catch {
    return AMBIGUOUS;
  } finally {
    clearTimeout(timer);
  }
}
