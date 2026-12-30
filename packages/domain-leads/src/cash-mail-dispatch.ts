import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { configuredEmailTransports } from '@interdomestik/domain-communications/email';
import {
  authorizeDeliveryOutcome,
  finishDeliveryOutcome,
  readDeliveryOutcome,
} from '@interdomestik/domain-communications/notification-deliveries';
import type { PaymentCopy } from '@interdomestik/domain-communications/payment-notice';
import { describeServerError } from '@interdomestik/domain-communications/server-error';
import { CashMailLocaleError, readPaymentMailbox } from './cash-decision-mail';

export type CashMailAuthority = TenantAuthority;
export type CashMailReservation = Parameters<typeof readPaymentMailbox>[2];
export type CashMailRejection = Parameters<typeof readPaymentMailbox>[4];
export type CashMailFinish = Parameters<typeof finishDeliveryOutcome>[2];

export async function prepareCashMail(
  authority: CashMailAuthority,
  reservation: CashMailReservation,
  copy: PaymentCopy,
  rejection: CashMailRejection
) {
  try {
    return await withTenantAuthority(authority, async tx => {
      const delivery = await readPaymentMailbox(tx, authority, reservation, copy, rejection);
      if ('cause' in delivery) {
        if (delivery.cause === 'recipient_ineligible')
          return {
            kind: 'finish',
            finish: { state: 'skipped', causeCode: delivery.cause },
          } as const;
        return { kind: 'finish', finish: { state: 'failed', causeCode: delivery.cause } } as const;
      }
      const [transport] = configuredEmailTransports();
      if (!transport)
        return {
          kind: 'finish',
          finish: { state: 'failed', causeCode: 'transport_unavailable' },
        } as const;

      // The reservation has no source deadline beyond the store's five-minute window.
      const lease = await authorizeDeliveryOutcome(tx, reservation, 'infinity');
      if (lease) return { kind: 'ready', delivery, transport, lease } as const;
      const stored = await readDeliveryOutcome(tx, reservation.id);
      if (stored?.state !== 'reserved') return { kind: 'held' } as const;
      return {
        kind: 'finish',
        finish: { state: 'failed', causeCode: 'schedule_expired' },
      } as const;
    });
  } catch (error) {
    const causeCode =
      error instanceof CashMailLocaleError ? 'locale_unavailable' : 'preparation_failed';
    const cause = describeServerError(error instanceof CashMailLocaleError ? error.cause : error);
    return { kind: 'incident', finish: { state: 'failed', causeCode }, cause } as const;
  }
}

export type ReadyCashMail = Extract<Awaited<ReturnType<typeof prepareCashMail>>, { kind: 'ready' }>;

export async function finishCashMailOutcome(
  authority: CashMailAuthority,
  id: string,
  finish: CashMailFinish,
  leaseToken?: string
) {
  let finishFailed = false;
  try {
    const saved = await withTenantAuthority(authority, tx =>
      finishDeliveryOutcome(tx, id, finish, leaseToken)
    );
    if (saved) return { kind: 'confirmed' } as const;
  } catch {
    finishFailed = true;
  }
  try {
    const stored = await withTenantAuthority(authority, tx => readDeliveryOutcome(tx, id));
    const confirmed = stored?.state === finish.state && stored.causeCode === finish.causeCode;
    return { kind: 'read-back', confirmed, finishFailed } as const;
  } catch {
    return { kind: 'read-error' } as const;
  }
}
