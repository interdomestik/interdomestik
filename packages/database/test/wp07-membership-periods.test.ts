import assert from 'node:assert/strict';
import test from 'node:test';

import { withDisposableClient } from '../src/disposable-client';
import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { scratchServerMissing, type ScratchClient } from './pg16/scratch-database';
import { asTenant } from './runtime-grants-restricted.proof';
import { withPeriodsFixture } from './wp07-membership-periods.fixture';
import {
  expectPeriodRejection,
  insertPeriod,
  overlap,
  period,
  provePeriodIntegrity,
  seedSubjects,
  type Subject,
} from './wp07-membership-periods.rows';

class RollbackPeriodFixture extends Error {}

async function proveRuntimeDenials(runtime: ScratchClient, role: string, subject: Subject) {
  const [identity] = await runtime`
    select session_user as session, current_user as effective, rolsuper as superuser,
      rolbypassrls as bypass, pg_catalog.has_any_column_privilege(current_user, 'public.claim', 'SELECT') as provisioned
    from pg_catalog.pg_roles where rolname = current_user
  `;
  assert.deepEqual(identity, {
    session: role,
    effective: role,
    superuser: false,
    bypass: false,
    provisioned: true,
  });
  const valid = period(subject, '2026-03-01', '2026-03-02');
  for (const operation of [
    'select id from public.membership_periods',
    'update public.membership_periods set starts_on = current_date',
    'delete from public.membership_periods',
    'truncate public.membership_periods',
  ]) {
    await expectPeriodRejection(
      asTenant(runtime, subject.tenant, tx => tx.unsafe(operation)),
      '42501'
    );
  }
  await expectPeriodRejection(
    asTenant(runtime, subject.tenant, tx => insertPeriod(tx, valid)),
    '42501'
  );
}

async function proveExclusiveRace(
  db: ScratchClient,
  scratchUrl: URL,
  subject: Subject,
  commitFirst: boolean
) {
  const month = commitFirst ? '04' : '05';
  const first = period(subject, `2026-${month}-01`, `2026-${month}-03`);
  const waiting = period(subject, `2026-${month}-02`, `2026-${month}-04`);
  await withDisposableClient(
    scratchUrl.toString(),
    { applicationName: 'wp07_periods_holder' },
    holder =>
      withDisposableClient(
        scratchUrl.toString(),
        { applicationName: 'wp07_periods_waiter' },
        async waiter => {
          const locked = signal();
          const release = signal();
          let holderPid = 0;
          const [{ pid: waiterPid }] = await waiter<
            { pid: number }[]
          >`select pg_backend_pid() as pid`;
          const held = holder.begin(async tx => {
            const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
            holderPid = pid;
            assert.notEqual(holderPid, waiterPid);
            await insertPeriod(tx, first);
            locked.resolve();
            await release.promise;
            if (!commitFirst) throw new RollbackPeriodFixture();
          });
          let pending: Promise<unknown> | undefined;
          try {
            await Promise.race([locked.promise, held]);
            pending = waiter.begin(async tx => {
              await tx`set local lock_timeout = '10s'`;
              await insertPeriod(tx, waiting);
            });
            await Promise.race([
              waitForLockWaiters(db, holderPid, 1),
              pending.then(() =>
                assert.fail('contending insert finished before the lock was released')
              ),
            ]);
            const [blocked] = await db`
          select ${holderPid}::int = any(pg_catalog.pg_blocking_pids(${waiterPid}::int)) as waiting
        `;
            assert.equal(blocked.waiting, true, 'the insert waits for the held transaction');
            release.resolve();
            if (commitFirst) {
              await held;
              await expectPeriodRejection(pending, '23P01', overlap);
            } else {
              await assert.rejects(held, RollbackPeriodFixture);
              await pending;
            }
          } finally {
            release.resolve();
            await Promise.allSettled([held, pending]);
          }
        }
      )
  );
  const persisted = await db`
    select id from public.membership_periods where id in (${first.id}, ${waiting.id})
  `;
  assert.deepEqual([...persisted], [{ id: commitFirst ? first.id : waiting.id }]);
}

test('WP-07 membership period journal keeps the table dormant and rejects overlapping coverage', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withPeriodsFixture(async ({ db, runtime, runtimeRole, scratchUrl }) => {
    const { first, second, other } = await seedSubjects(db);
    await t.test('the provisioned login has no direct table or column access', () =>
      proveRuntimeDenials(runtime, runtimeRole, first)
    );
    await t.test(
      'the journal enforces finite days, tenant-qualified identity and non-overlap',
      () => provePeriodIntegrity(db, first, second, other)
    );
    await t.test(
      'when the first insert commits, the observed waiter receives the named exclusion',
      () => proveExclusiveRace(db, scratchUrl, first, true)
    );
    await t.test('when the first insert rolls back, only the observed waiter commits', () =>
      proveExclusiveRace(db, scratchUrl, first, false)
    );
  });
});
