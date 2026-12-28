import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { TransactionSql } from 'postgres';
import { runSequentially } from './in-order';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';

type Scope = (tenant: string, work: (tx: TransactionSql) => Promise<void>) => Promise<void>;
const denied = { code: '42501' };
export const outcomeJournal = fileURLToPath(new URL('../drizzle/', import.meta.url));

export async function assertForeignOutcomeHidden(tx: TransactionSql, id: string) {
  const visible = await tx`select id from public.notification_delivery_outcomes where id = ${id}`;
  assert.equal(visible.length, 0);
  const altered = await tx`update public.notification_delivery_outcomes
    set state = 'dispatching', lease_token = ${randomUUID()}
    where id = ${id} returning id`;
  assert.equal(altered.length, 0);
}

export async function proveRights(scope: Scope) {
  // This deliberately supplies a foreign tenant through SQL to probe WITH CHECK.
  await assert.rejects(
    scope(foreign, async tx => {
      await tx`insert into notification_delivery_outcomes
        (tenant_id,id,kind,channel) values (${home},${randomUUID()},'password_reset','email')`;
    }),
    denied
  );
  await runSequentially(
    [
      'select lease_token, finish_lease, lease_until from notification_delivery_outcomes',
      'update notification_delivery_outcomes set created_at = now() where false',
      'update notification_delivery_outcomes set tenant_id = current_user where false',
      'delete from notification_delivery_outcomes where false',
      'truncate notification_delivery_outcomes',
      "insert into notification_delivery_outcomes (tenant_id,id,kind,channel,state) values ('outcome-home', gen_random_uuid(), 'password_reset','email','sent')",
    ],
    async statement => {
      await assert.rejects(
        scope(home, async tx => {
          await tx.unsafe(statement);
        }),
        denied,
        statement
      );
    }
  );
}
