import { provesNotAccepted } from '@interdomestik/database/constants';
import type { DeliveryFailure } from '../delivery-outcome';
import type { EmailTransport } from '../email';
import type { ClaimedDelivery, Delivery, DeliveryTransport } from './types';

export const claimDeliveryCodes = {
  authorized: 'dispatch_authorized',
  unknown: 'acceptance_unknown',
  missing: 'finish_missing',
} as const;

export function chooseTransport(
  row: Delivery,
  configured: readonly EmailTransport[]
): DeliveryTransport | null {
  if (row.channel === 'push')
    return !row.transport || row.transport === 'webpush' ? 'webpush' : null;
  if (row.transport) {
    return row.transport !== 'webpush' && configured.includes(row.transport) ? row.transport : null;
  }
  const preferred = row.avoidTransport === 'smtp' ? 'resend' : 'smtp';
  return configured.includes(preferred) ? preferred : (configured[0] ?? null);
}

export function deliveryFailure(
  code: DeliveryFailure['code'],
  retryable: boolean
): DeliveryFailure {
  return { ok: false, retryable, code, detail: code };
}

export function failureTransition(
  row: Pick<ClaimedDelivery, 'attempts' | 'transport' | 'avoidTransport'>,
  failure: DeliveryFailure,
  transport: DeliveryTransport | null,
  configured: readonly EmailTransport[]
) {
  const unknown = !provesNotAccepted(failure.code);
  const refused =
    !unknown && !row.transport && transport && transport !== 'webpush' ? transport : null;
  const hasAlternate = refused !== null && configured.some(item => item !== refused);
  const retry = !unknown && row.attempts < 8 && (failure.retryable || hasAlternate);
  const delayMs =
    hasAlternate && !row.avoidTransport
      ? 0
      : Math.min(86_400_000, 900_000 * 2 ** (row.attempts - 1));

  return {
    unknown,
    retry,
    delayMs,
    transport: refused ? null : (transport ?? row.transport),
    avoidTransport: refused ?? row.avoidTransport,
  };
}
