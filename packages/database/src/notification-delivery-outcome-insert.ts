import { sql } from 'drizzle-orm';
import type { notificationDeliveryOutcomes } from './schema/notification-delivery-outcomes';
import type { TenantTransaction } from './tenant';

type Outcome = typeof notificationDeliveryOutcomes.$inferSelect;
type Reservation = Pick<Outcome, 'id' | 'kind' | 'channel'>;
type Inserted = Omit<Outcome, 'leaseToken' | 'finishLease' | 'leaseUntil'>;

export async function insertDeliveryOutcomeReservation(tx: TenantTransaction, values: Reservation) {
  // The trigger owns the remaining columns. Drizzle .values() would name them with DEFAULT.
  const [inserted] = await tx.execute<Inserted>(sql`
    insert into public.notification_delivery_outcomes (tenant_id, id, kind, channel)
    values ((select current_setting('app.current_access_tenant_id', true))::text,
      ${values.id}, ${values.kind}, ${values.channel})
    on conflict (tenant_id, id) do nothing
    returning id, kind, channel, state, cause_code as "causeCode", attempts,
      created_at as "createdAt", updated_at as "updatedAt", finished_at as "finishedAt",
      tenant_id as "tenantId"
  `);
  return inserted;
}
