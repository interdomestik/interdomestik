import { after } from 'next/server';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  configuredEmailTransports,
  sendEmailOutcome,
} from '@interdomestik/domain-communications/email';
import { describePublicReplyFailure } from '@interdomestik/domain-communications/messages/send';
import {
  authorizeDeliveryOutcome,
  finishDeliveryOutcome,
  provesNotAccepted,
  readDeliveryOutcome,
  safeFailureCause,
} from '@interdomestik/domain-communications/notification-deliveries';
import { CashMailLocaleError, readPaymentMailbox } from '@interdomestik/domain-leads/cash-decision';
import { paymentCopy } from '@/lib/notifications/payment-notice';

type Reservation = Parameters<typeof readPaymentMailbox>[2];
type Rejection = Parameters<typeof readPaymentMailbox>[4];
type Finish = Parameters<typeof finishDeliveryOutcome>[2];
const unknownAcceptance = { state: 'unconfirmed', causeCode: 'acceptance_unknown' } as const;

function reportMailError(reason: string, error: unknown) {
  console.error('Payment email failed', { reason, cause: describePublicReplyFailure(error) });
}

export async function finishCashMail(
  authority: TenantAuthority,
  id: string,
  finish: Finish,
  leaseToken?: string
) {
  try {
    const saved = await withTenantAuthority(authority, tx =>
      finishDeliveryOutcome(tx, id, finish, leaseToken)
    );
    if (saved) return;
  } catch (error) {
    reportMailError('finish_error', error);
  }
  try {
    const stored = await withTenantAuthority(authority, tx => readDeliveryOutcome(tx, id));
    if (stored?.state !== finish.state || stored.causeCode !== finish.causeCode)
      console.error('Payment email outcome not confirmed', { id });
  } catch (error) {
    reportMailError('finish_read_error', error);
  }
}

async function prepareCashMail(
  authority: TenantAuthority,
  reservation: Reservation,
  rejection: Rejection
) {
  return withTenantAuthority(authority, async tx => {
    const delivery = await readPaymentMailbox(tx, authority, reservation, paymentCopy, rejection);
    if ('cause' in delivery) {
      const finish: Finish =
        delivery.cause === 'recipient_ineligible'
          ? { state: 'skipped', causeCode: delivery.cause }
          : { state: 'failed', causeCode: delivery.cause };
      return { kind: 'finish' as const, finish };
    }
    const [transport] = configuredEmailTransports();
    if (!transport)
      return {
        kind: 'finish',
        finish: { state: 'failed', causeCode: 'transport_unavailable' },
      } as const;

    // The reservation has no source deadline beyond the store's five-minute window.
    const lease = await authorizeDeliveryOutcome(tx, reservation, 'infinity');
    if (lease) return { kind: 'ready' as const, delivery, transport, lease };
    const stored = await readDeliveryOutcome(tx, reservation.id);
    if (stored?.state !== 'reserved') return { kind: 'held' } as const;
    return { kind: 'finish', finish: { state: 'failed', causeCode: 'schedule_expired' } } as const;
  });
}

async function deliverCashMail(
  prepared: Extract<Awaited<ReturnType<typeof prepareCashMail>>, { kind: 'ready' }>
): Promise<Finish> {
  const { delivery, transport, lease } = prepared;
  const timeoutMs = Math.min(20_000, Date.parse(lease.authorizedAt) + 120_000 - Date.now());
  if (!(timeoutMs > 0)) return { state: 'unconfirmed', causeCode: 'finish_missing' };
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
  authority: TenantAuthority,
  reservation: Reservation,
  rejection: Rejection
) {
  const prepared = await prepareCashMail(authority, reservation, rejection).catch(error => {
    if (error instanceof CashMailLocaleError) {
      reportMailError('locale_unavailable', error.cause);
      return {
        kind: 'finish',
        finish: { state: 'failed', causeCode: 'locale_unavailable' },
      } as const;
    }
    reportMailError('preparation_failed', error);
    return {
      kind: 'finish',
      finish: { state: 'failed', causeCode: 'preparation_failed' },
    } as const;
  });
  if (prepared.kind === 'ready') {
    const finish = await deliverCashMail(prepared);
    const proof = finish.causeCode === 'finish_missing' ? undefined : prepared.lease.leaseToken;
    return finishCashMail(authority, reservation.id, finish, proof);
  }
  if (prepared.kind === 'finish') return finishCashMail(authority, reservation.id, prepared.finish);
}

export function scheduleCashMail(
  authority: TenantAuthority,
  reservation: Reservation,
  rejection: Rejection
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
