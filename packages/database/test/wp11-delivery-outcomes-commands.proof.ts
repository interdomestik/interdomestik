import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import type { Sql } from 'postgres';
import {
  authorizeDeliveryOutcome,
  finishDeliveryOutcome,
  projectDeliveryOutcomes,
  readDeliveryOutcome,
  reserveDeliveryOutcome,
} from '../../domain-communications/src/notification-deliveries/outcomes';
import * as schema from '../src/schema';
import type { TenantTransaction } from '../src/tenant';
import { runSequentially } from './in-order';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';
import { runtimeRole } from './wp11-notification-deliveries-rls.fixture';

const future = '2099-01-01T00:00:00Z';
const invalidTransition = (error: unknown) =>
  error instanceof Error &&
  'cause' in error &&
  typeof error.cause === 'object' &&
  error.cause !== null &&
  'code' in error.cause &&
  error.cause.code === '23514';

export function withOutcomeRuntime<T>(
  admin: Sql,
  tenant: string,
  work: (tx: TenantTransaction) => Promise<T>,
  role = runtimeRole
) {
  return drizzle(admin, { schema }).transaction(async tx => {
    await tx.execute(sql`set local role ${sql.identifier(role)}`);
    await tx.execute(sql`set local row_security = on`);
    await tx.execute(sql`select set_config('app.current_tenant_id', ${tenant}, true),
      set_config('app.current_access_tenant_id', ${tenant}, true)`);
    const [posture] =
      await tx.execute(sql`select current_user as role, rolsuper or rolbypassrls as bypass
      from pg_roles where rolname = current_user`);
    assert.deepEqual(posture, { role, bypass: false });
    return work(tx);
  });
}

const email = (id = randomUUID()) => ({ id, kind: 'password_reset', channel: 'email' }) as const;

async function reserveEmail(tx: TenantTransaction) {
  const result = await reserveDeliveryOutcome(tx, email());
  assert.ok(result.inserted);
  return result.reservation;
}

export async function proveOutcomeReservation(admin: Sql, role: string) {
  const input = email();
  const first = await withOutcomeRuntime(
    admin,
    home,
    async tx => {
      await tx.execute(sql`select pg_sleep(0.01)`);
      const result = await reserveDeliveryOutcome(tx, input);
      assert.ok(result.inserted);
      assert.equal(result.outcome.state, 'reserved');
      assert.equal(result.outcome.attempts, 0);
      assert.equal(result.outcome.updatedAt, result.outcome.createdAt);
      const [clock] = await tx.execute<{ afterStart: boolean }>(
        sql`select ${result.outcome.createdAt}::timestamptz > transaction_timestamp() as "afterStart"`
      );
      assert.equal(clock.afterStart, true);
      assert.deepEqual(await readDeliveryOutcome(tx, input.id), result.outcome);
      assert.deepEqual(await reserveDeliveryOutcome(tx, input), {
        inserted: false,
        outcome: result.outcome,
      });
      return result.reservation;
    },
    role
  );
  const second = await withOutcomeRuntime(
    admin,
    foreign,
    async tx => {
      assert.equal(await readDeliveryOutcome(tx, input.id), undefined);
      assert.equal(await authorizeDeliveryOutcome(tx, first, future), undefined);
      // Probe RLS directly as well, without the production queries' tenant predicates.
      const visible = await tx.execute(
        sql`select id from public.notification_delivery_outcomes where id = ${input.id}`
      );
      const altered = await tx.execute(sql`update public.notification_delivery_outcomes
        set state = 'dispatching', lease_token = ${randomUUID()}
        where id = ${input.id} returning id`);
      assert.equal(visible.length, 0);
      assert.equal(altered.length, 0);
      const result = await reserveDeliveryOutcome(tx, input);
      assert.ok(result.inserted);
      assert.equal(result.outcome.state, 'reserved');
      assert.deepEqual(await readDeliveryOutcome(tx, input.id), result.outcome);
      assert.equal(await authorizeDeliveryOutcome(tx, first, future), undefined);
      return result.reservation;
    },
    role
  );
  await assert.rejects(
    withOutcomeRuntime(
      admin,
      home,
      tx => reserveDeliveryOutcome(tx, { ...input, kind: 'activation' }),
      role
    ),
    /Delivery outcome identity conflict/u
  );
  return { first, second };
}

async function proveOutcomeFinishes(admin: Sql) {
  await withOutcomeRuntime(admin, home, async tx => {
    const pending = await reserveEmail(tx);
    assert.equal(await authorizeDeliveryOutcome(tx, pending, '2000-01-01T00:00:00Z'), undefined);
    assert.equal(
      (await finishDeliveryOutcome(tx, pending.id, { state: 'skipped', causeCode: 'expired' }))
        ?.state,
      'skipped'
    );
    const inbox = await reserveDeliveryOutcome(tx, {
      id: randomUUID(),
      kind: 'inbox_write',
      channel: 'in_app',
    });
    assert.ok(inbox.inserted);
    assert.equal(await authorizeDeliveryOutcome(tx, inbox.reservation, future), undefined);
    const failure = await finishDeliveryOutcome(tx, inbox.reservation.id, {
      state: 'failed',
      causeCode: 'inbox_write_failed',
    });
    assert.equal(failure?.causeCode, 'inbox_write_failed');
    assert.equal(failure?.attempts, 0);
    assert.equal(failure?.finishedAt, failure?.updatedAt);
  });
  await runSequentially(
    [
      { state: 'sent', causeCode: null },
      { state: 'failed', causeCode: 'provider_refused' },
      { state: 'skipped', causeCode: 'recipient_ineligible' },
      { state: 'unconfirmed', causeCode: 'acceptance_unknown' },
    ] as const,
    result =>
      withOutcomeRuntime(admin, home, async tx => {
        const reservation = await reserveEmail(tx);
        const lease = await authorizeDeliveryOutcome(tx, reservation, future);
        assert.ok(lease);
        const finished = await finishDeliveryOutcome(tx, reservation.id, result, lease.leaseToken);
        assert.ok(finished);
        assert.equal(finished.state, result.state);
        assert.equal(finished.causeCode, result.causeCode);
        assert.equal(finished.attempts, 1);
        assert.equal(finished.finishedAt, finished.updatedAt);
        assert.equal(
          await finishDeliveryOutcome(tx, reservation.id, result, lease.leaseToken),
          undefined
        );
      })
  );
}

async function proveOutcomeExpiry(admin: Sql, pending: string) {
  const { reservation, lease } = await withOutcomeRuntime(admin, home, async tx => {
    const reservation = await reserveEmail(tx);
    const lease = await authorizeDeliveryOutcome(tx, reservation, future);
    assert.ok(lease);
    return { reservation, lease };
  });
  const dispatching = reservation.id;
  // Set the fixture clock fields, restoring the trigger before the restricted role runs.
  await admin.begin(async tx => {
    await tx`alter table notification_delivery_outcomes disable trigger notification_delivery_outcomes_guard`;
    await tx`update notification_delivery_outcomes set
      created_at = statement_timestamp() - interval '6 minutes',
      updated_at = statement_timestamp() - interval '6 minutes'
      where tenant_id=${home} and id=${pending}`;
    await tx`update notification_delivery_outcomes set
      created_at = statement_timestamp() - interval '5 minutes',
      updated_at = statement_timestamp() - interval '4 minutes',
      lease_until = statement_timestamp() - interval '2 minutes'
      where tenant_id=${home} and id=${dispatching}`;
    await tx`alter table notification_delivery_outcomes enable trigger notification_delivery_outcomes_guard`;
  });
  const sent = { state: 'sent', causeCode: null } as const;
  await assert.rejects(
    withOutcomeRuntime(admin, home, tx =>
      finishDeliveryOutcome(tx, dispatching, sent, lease.leaseToken)
    ),
    invalidTransition
  );
  await withOutcomeRuntime(admin, home, async tx => {
    const verifyList = async () => {
      const failed = await projectDeliveryOutcomes(tx, { status: 'failed', limit: 25 });
      const held = await projectDeliveryOutcomes(tx, { status: 'unconfirmed', limit: 25 });
      assert.equal(failed.find(row => row.id === pending)?.cause, 'schedule_expired');
      assert.equal(held.find(row => row.id === dispatching)?.cause, 'finish_missing');
      assert.ok(held.some(row => row.cause === 'acceptance_unknown'));
      assert.ok(failed.some(row => row.cause === 'provider_refused'));
    };
    await verifyList();
    const expired = await finishDeliveryOutcome(tx, pending, {
      state: 'failed',
      causeCode: 'schedule_expired',
    });
    const held = await finishDeliveryOutcome(tx, dispatching, {
      state: 'unconfirmed',
      causeCode: 'finish_missing',
    });
    assert.equal(expired?.causeCode, 'schedule_expired');
    assert.equal(held?.causeCode, 'finish_missing');
    assert.equal(held?.attempts, 1);
    assert.equal(held?.finishedAt, held?.updatedAt);
    assert.equal(await authorizeDeliveryOutcome(tx, reservation, future), undefined);
    await verifyList();
  });
  // The trigger must also reject reauthorization at the database boundary.
  await assert.rejects(
    withOutcomeRuntime(admin, home, tx =>
      tx.execute(sql`update public.notification_delivery_outcomes
        set state = 'dispatching', lease_token = ${randomUUID()}
        where tenant_id = ${home} and id = ${dispatching}`)
    ),
    invalidTransition
  );
  await withOutcomeRuntime(admin, foreign, async tx => {
    const failed = await projectDeliveryOutcomes(tx, { status: 'failed', limit: 25 });
    assert.deepEqual(failed, []);
    const unconfirmed = await projectDeliveryOutcomes(tx, { status: 'unconfirmed', limit: 25 });
    assert.deepEqual(unconfirmed, []);
  });
}

async function proveSharedOutcomeId(admin: Sql) {
  const { first: reservation, second } = await proveOutcomeReservation(admin, runtimeRole);
  const readState = (tenant: string) =>
    withOutcomeRuntime(
      admin,
      tenant,
      async tx => (await readDeliveryOutcome(tx, reservation.id))?.state
    );
  assert.equal(await readState(home), 'reserved');
  assert.equal(await readState(foreign), 'reserved');
  const authorize = () =>
    withOutcomeRuntime(admin, home, tx => authorizeDeliveryOutcome(tx, reservation, future));
  const results = await Promise.all([authorize(), authorize()]);
  assert.equal(results.filter(Boolean).length, 1);
  const authorization = results[0] ?? results[1];
  assert.ok(authorization);
  assert.equal(await readState(foreign), 'reserved');
  const sent = { state: 'sent', causeCode: null } as const;
  const finish = (tenant: string, token: string) =>
    withOutcomeRuntime(admin, tenant, tx => finishDeliveryOutcome(tx, reservation.id, sent, token));
  await assert.rejects(finish(home, randomUUID()), invalidTransition);
  const foreignLease = await withOutcomeRuntime(admin, foreign, tx =>
    authorizeDeliveryOutcome(tx, second, future)
  );
  assert.ok(foreignLease);
  await assert.rejects(finish(foreign, authorization.leaseToken), invalidTransition);
  assert.equal((await finish(home, authorization.leaseToken))?.state, 'sent');
  assert.equal(await readState(foreign), 'dispatching');
  assert.equal((await finish(foreign, foreignLease.leaseToken))?.state, 'sent');
  assert.equal(await readState(home), 'sent');
}

export async function proveOutcomeCommands(admin: Sql) {
  await proveSharedOutcomeId(admin);
  const pending = await withOutcomeRuntime(admin, home, reserveEmail);
  await assert.rejects(
    withOutcomeRuntime(admin, home, tx =>
      finishDeliveryOutcome(tx, pending.id, { state: 'sent', causeCode: null })
    ),
    invalidTransition
  );
  await assert.rejects(
    withOutcomeRuntime(admin, home, tx =>
      finishDeliveryOutcome(tx, pending.id, { state: 'failed', causeCode: 'schedule_expired' })
    ),
    invalidTransition
  );
  await proveOutcomeFinishes(admin);
  await proveOutcomeExpiry(admin, pending.id);
}
