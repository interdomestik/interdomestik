import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as poll } from 'node:timers/promises';
import { sql } from 'drizzle-orm';
import type { Sql, TransactionSql } from 'postgres';
import type { TenantTransaction } from '../src/tenant';
import { signal } from './exchange-rates-lock.fixture';
import { home } from './wp11-delivery-outcomes-hold.proof';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';

async function waitForExpiryLock(holder: TransactionSql, blocker: number, waiter: number) {
  const deadline = Date.now() + 4_000;
  do {
    const blocked = await holder<{ blocked: boolean }[]>`
      select ${blocker}::int = any(pg_blocking_pids(${waiter}::int)) as blocked`.then(([row]) =>
      row.blocked ? true : poll(20, false)
    );
    if (blocked) return;
  } while (Date.now() < deadline);
  assert.fail('The stored expiry transition did not wait for the authorization row lock');
}

export async function proveLateOutcomeAuthorization(admin: Sql) {
  const {
    finishDeliveryOutcome,
    projectDeliveryOutcomes,
    readDeliveryOutcome,
    reserveDeliveryOutcome,
  } = await import('../../domain-communications/src/notification-deliveries/outcomes');
  const id = randomUUID();
  await withOutcomeRuntime(home, async tx => {
    const result = await reserveDeliveryOutcome(tx, {
      id,
      kind: 'password_reset',
      channel: 'email',
    });
    assert.ok(result.inserted);
  });
  // Fixture clocks represent a reservation seven minutes ago and authorization four minutes later.
  await admin.begin(async tx => {
    await tx`set local session_replication_role = replica`;
    await tx`update notification_delivery_outcomes
      set created_at = statement_timestamp() - interval '7 minutes',
        updated_at = statement_timestamp() - interval '7 minutes'
      where tenant_id = ${home} and id = ${id}`;
  });

  const assertUnconfirmed = (state: 'reserved' | 'dispatching') =>
    withOutcomeRuntime(home, async tx => {
      assert.equal((await readDeliveryOutcome(tx, id))?.state, state);
      const failed = await projectDeliveryOutcomes(tx, { status: 'failed', limit: 25 });
      assert.equal(
        failed.find(row => row.id === id),
        undefined
      );
      const unconfirmed = await projectDeliveryOutcomes(tx, { status: 'unconfirmed', limit: 25 });
      assert.equal(unconfirmed.find(row => row.id === id)?.cause, 'finish_missing');
    });

  const backendReady = signal();
  let waiter = 0;
  const expire = async (tx: TenantTransaction) => {
    await tx.execute(sql`set local lock_timeout = '5s'`);
    const [{ pid }] = await tx.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`);
    waiter = pid;
    backendReady.resolve();
    return finishDeliveryOutcome(tx, id, { state: 'failed', causeCode: 'schedule_expired' });
  };
  let expiry: ReturnType<typeof expire> | undefined;
  try {
    // This suite has one runtime connection. Hold the fixture version on the scratch admin.
    await admin.begin(async holder => {
      await holder`set local session_replication_role = replica`;
      const [{ pid }] = await holder<{ pid: number }[]>`
        update notification_delivery_outcomes
        set state = 'dispatching', attempts = 1, lease_token = ${randomUUID()},
          updated_at = created_at + interval '4 minutes',
          lease_until = created_at + interval '6 minutes'
        where tenant_id = ${home} and id = ${id}
        returning pg_backend_pid() as pid`;
      await holder`set local session_replication_role = origin`;
      await assertUnconfirmed('reserved');
      expiry = withOutcomeRuntime(home, expire);
      await Promise.race([
        backendReady.promise,
        expiry.then(() => assert.fail('Expiry finished before attempting the row lock')),
      ]);
      await waitForExpiryLock(holder, pid, waiter);
    });
    assert.equal(await expiry, undefined);
    await assertUnconfirmed('dispatching');
  } finally {
    await Promise.allSettled([expiry]);
  }
}
