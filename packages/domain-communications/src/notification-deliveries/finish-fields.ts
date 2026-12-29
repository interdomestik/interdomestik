import type { notificationDeliveries } from '@interdomestik/database/schema';
import { sql } from 'drizzle-orm';
import type { PgUpdateSetSource } from 'drizzle-orm/pg-core';
import type { DeliveryFailure } from '../delivery-outcome';
import type { EmailTransport } from '../email';
import { claimDeliveryCodes, failureTransition } from './transport';
import type { ClaimedDelivery, DeliveryTransport } from './types';

export function deliveryFailureFields(
  row: ClaimedDelivery,
  failure: DeliveryFailure,
  transport: DeliveryTransport | null,
  configured: readonly EmailTransport[]
) {
  const transition = failureTransition(row, failure, transport, configured);
  const fields: PgUpdateSetSource<typeof notificationDeliveries> = {
    lastErrorCode: transition.unknown ? claimDeliveryCodes.unknown : failure.code,
    transport: transition.transport,
    avoidTransport: transition.avoidTransport,
  };
  if (transition.retry) {
    fields.nextAttemptAt = sql`clock_timestamp() + interval '1 millisecond' * ${transition.delayMs}`;
  }
  return {
    state: transition.retry ? ('queued' as const) : ('failed' as const),
    fields,
    unknown: transition.unknown,
  };
}
