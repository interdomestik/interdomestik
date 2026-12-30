import { after } from 'next/server';
import { sendEmailOutcome } from '@interdomestik/domain-communications/email';
import { describePublicReplyFailure } from '@interdomestik/domain-communications/messages/send';
import {
  provesNotAccepted,
  safeFailureCause,
} from '@interdomestik/domain-communications/notification-deliveries';
import {
  finishCashMailOutcome,
  prepareCashMail,
  type CashMailAuthority,
  type CashMailFinish,
  type CashMailRejection,
  type CashMailReservation,
  type ReadyCashMail,
} from '@interdomestik/domain-leads/cash-decision';
import { paymentCopy } from '@/lib/notifications/payment-notice';

const unknownAcceptance = { state: 'unconfirmed', causeCode: 'acceptance_unknown' } as const;

function reportMailError(reason: string, error: unknown) {
  console.error('Payment email failed', { reason, cause: describePublicReplyFailure(error) });
}

export async function finishCashMail(
  authority: CashMailAuthority,
  id: string,
  finish: CashMailFinish,
  leaseToken?: string
) {
  const result = await finishCashMailOutcome(authority, id, finish, leaseToken);
  if (result.kind === 'read-error') {
    console.error('Payment email failed', { reason: 'finish_read_error' });
  }
  if (result.kind === 'read-back') {
    if (result.finishFailed) console.error('Payment email failed', { reason: 'finish_error' });
    if (!result.confirmed) console.error('Payment email outcome not confirmed', { id });
  }
}

async function deliverCashMail(prepared: ReadyCashMail): Promise<CashMailFinish> {
  const { delivery, transport, lease } = prepared;
  const timeoutMs = Math.min(20_000, Date.parse(lease.authorizedAt) + 120_000 - Date.now());
  if (Number.isNaN(timeoutMs) || timeoutMs <= 0)
    return { state: 'unconfirmed', causeCode: 'finish_missing' };
  try {
    const result = await sendEmailOutcome(transport, delivery.email, delivery.template, {
      idempotencyKey: lease.id,
      timeoutMs,
    });
    if (result?.ok === true && result.transport === transport)
      return { state: 'sent', causeCode: null };
    if (
      result?.ok !== false ||
      typeof result.retryable !== 'boolean' ||
      !provesNotAccepted(result.code)
    )
      return unknownAcceptance;
    if (result.code === 'email_suppressed') return { state: 'skipped', causeCode: 'suppressed' };
    const causeCode = safeFailureCause(result.code);
    if (causeCode === 'provider_refused' || causeCode === 'transport_unavailable')
      return { state: 'failed', causeCode };
    return unknownAcceptance;
  } catch (error) {
    reportMailError('delivery_error', error);
    return unknownAcceptance;
  }
}

async function dispatchCashMail(
  authority: CashMailAuthority,
  reservation: CashMailReservation,
  rejection: CashMailRejection
) {
  const prepared = await prepareCashMail(authority, reservation, paymentCopy, rejection);
  if (prepared.kind === 'incident') {
    console.error('Payment email failed', {
      reason: prepared.finish.causeCode,
      cause: prepared.cause,
    });
    return finishCashMail(authority, reservation.id, prepared.finish);
  }
  if (prepared.kind === 'ready') {
    const finish = await deliverCashMail(prepared);
    const proof = finish.causeCode === 'finish_missing' ? undefined : prepared.lease.leaseToken;
    return finishCashMail(authority, reservation.id, finish, proof);
  }
  if (prepared.kind === 'finish') return finishCashMail(authority, reservation.id, prepared.finish);
}

export function scheduleCashMail(
  authority: CashMailAuthority,
  reservation: CashMailReservation,
  rejection: CashMailRejection
) {
  try {
    after(() => dispatchCashMail(authority, reservation, rejection));
  } catch (error) {
    reportMailError('schedule_error', error);
    return finishCashMail(authority, reservation.id, {
      state: 'failed',
      causeCode: 'schedule_failed',
    });
  }
}
