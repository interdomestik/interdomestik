import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql } from 'drizzle-orm';
import type { Sql } from 'postgres';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import type { TenantTransaction } from '../src/tenant';
import { runSequentially } from './in-order';
import { observedPair } from './pool-proof.fixture';
import { foreign, home } from './wp11-delivery-outcomes-hold.proof';
import { assertForeignOutcomeHidden } from './wp11-delivery-outcomes-rls.fixture';
import { restricted, runtimeRole } from './wp11-notification-deliveries-rls.fixture';

const future = '2099-01-01T00:00:00Z';
const invalidTransition = (error: unknown) =>
  error instanceof Error &&
  'cause' in error &&
  typeof error.cause === 'object' &&
  error.cause !== null &&
  'code' in error.cause &&
  error.cause.code === '23514';

export async function withOutcomeRuntime<T>(
  tenant: string,
  work: (tx: TenantTransaction) => Promise<T>
) {
  const { withTenantAuthority } = await import('../src/tenant-authority-context');
  await observedPair();
  return withTenantAuthority(mintTestTenantAuthority(tenant), async tx => {
    const [posture] =
      await tx.execute(sql`select current_user as role, rolsuper or rolbypassrls as bypass
      from pg_roles where rolname = current_user`);
    assert.deepEqual(posture, { role: runtimeRole, bypass: false });
    return work(tx);
  });
}

const email = (id = randomUUID()) => ({ id, kind: 'password_reset', channel: 'email' }) as const;

async function reserveEmail(tx: TenantTransaction) {
  const { reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const result = await reserveDeliveryOutcome(tx, email());
  assert.ok(result.inserted);
  return result.reservation;
}

export async function proveOutcomeReservation(admin: Sql) {
  const { authorizeDeliveryOutcome, readDeliveryOutcome, reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const input = email();
  const first = await withOutcomeRuntime(home, async tx => {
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
  });
  await restricted(admin, foreign, tx => assertForeignOutcomeHidden(tx, input.id));
  const second = await withOutcomeRuntime(foreign, async tx => {
    assert.equal(await readDeliveryOutcome(tx, input.id), undefined);
    assert.equal(await authorizeDeliveryOutcome(tx, first, future), undefined);
    const result = await reserveDeliveryOutcome(tx, input);
    assert.ok(result.inserted);
    assert.equal(result.outcome.state, 'reserved');
    assert.deepEqual(await readDeliveryOutcome(tx, input.id), result.outcome);
    assert.equal(await authorizeDeliveryOutcome(tx, first, future), undefined);
    return result.reservation;
  });
  await assert.rejects(
    withOutcomeRuntime(home, tx => reserveDeliveryOutcome(tx, { ...input, kind: 'activation' })),
    /Delivery outcome identity conflict/u
  );
  return { first, second };
}

async function proveOutcomeFinishes() {
  const { authorizeDeliveryOutcome, finishDeliveryOutcome, reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  await withOutcomeRuntime(home, async tx => {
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
      withOutcomeRuntime(home, async tx => {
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
  const { authorizeDeliveryOutcome, finishDeliveryOutcome, projectDeliveryOutcomes } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const { reservation, lease } = await withOutcomeRuntime(home, async tx => {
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
    withOutcomeRuntime(home, tx => finishDeliveryOutcome(tx, dispatching, sent, lease.leaseToken)),
    invalidTransition
  );
  await withOutcomeRuntime(home, async tx => {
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
    restricted(
      admin,
      home,
      tx => tx`update public.notification_delivery_outcomes
        set state = 'dispatching', lease_token = ${randomUUID()}
        where tenant_id = ${home} and id = ${dispatching}`
    ),
    { code: '23514' }
  );
  await withOutcomeRuntime(foreign, async tx => {
    const failed = await projectDeliveryOutcomes(tx, { status: 'failed', limit: 25 });
    assert.deepEqual(failed, []);
    const unconfirmed = await projectDeliveryOutcomes(tx, { status: 'unconfirmed', limit: 25 });
    assert.deepEqual(unconfirmed, []);
  });
}

async function proveLiveReauthorization(admin: Sql, id: string, token: string) {
  const read = () => admin`select row_to_json(outcome)::text as snapshot,
      state = 'dispatching' and lease_until > clock_timestamp() as live
    from public.notification_delivery_outcomes as outcome
    where tenant_id = ${home} and id = ${id}`;
  const [before] = await read();
  assert.equal(before.live, true);
  await runSequentially(
    [
      [token, 'Invalid outcome transition or lease proof'],
      [randomUUID(), 'Unexpected outcome token write'],
    ] as const,
    async ([candidate, message]) => {
      await assert.rejects(
        restricted(
          admin,
          home,
          tx => tx`update public.notification_delivery_outcomes
            set state = 'dispatching', lease_token = ${candidate}
            where tenant_id = ${home} and id = ${id}`
        ),
        { code: '23514', message }
      );
      const [after] = await read();
      assert.deepEqual(after, before);
    }
  );
}

async function proveSharedOutcomeId(admin: Sql) {
  const { authorizeDeliveryOutcome, finishDeliveryOutcome, readDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const { first: reservation, second } = await proveOutcomeReservation(admin);
  const readState = (tenant: string) =>
    withOutcomeRuntime(tenant, async tx => (await readDeliveryOutcome(tx, reservation.id))?.state);
  assert.equal(await readState(home), 'reserved');
  assert.equal(await readState(foreign), 'reserved');
  const authorize = () =>
    withOutcomeRuntime(home, tx => authorizeDeliveryOutcome(tx, reservation, future));
  // Submit both requests together. The cap-one runtime pool queues the second transaction.
  const results = await Promise.all([authorize(), authorize()]);
  assert.equal(results.filter(Boolean).length, 1);
  const authorization = results[0] ?? results[1];
  assert.ok(authorization);
  await proveLiveReauthorization(admin, reservation.id, authorization.leaseToken);
  assert.equal(await readState(foreign), 'reserved');
  const sent = { state: 'sent', causeCode: null } as const;
  const finish = (tenant: string, token: string) =>
    withOutcomeRuntime(tenant, tx => finishDeliveryOutcome(tx, reservation.id, sent, token));
  await assert.rejects(finish(home, randomUUID()), invalidTransition);
  const foreignLease = await withOutcomeRuntime(foreign, tx =>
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
  const { finishDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  await proveSharedOutcomeId(admin);
  const pending = await withOutcomeRuntime(home, reserveEmail);
  await assert.rejects(
    withOutcomeRuntime(home, tx =>
      finishDeliveryOutcome(tx, pending.id, { state: 'sent', causeCode: null })
    ),
    invalidTransition
  );
  await assert.rejects(
    withOutcomeRuntime(home, tx =>
      finishDeliveryOutcome(tx, pending.id, { state: 'failed', causeCode: 'schedule_expired' })
    ),
    invalidTransition
  );
  await proveOutcomeFinishes();
  await proveOutcomeExpiry(admin, pending.id);
}
