import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { runSequentially } from './in-order';
import { ids, roleCommand, seedK1, withK1Login } from './k1-role-writer.fixture';
import {
  answeredCommandLocksFirst,
  reviewLocksFirst,
} from './privacy-request-answered-review.proofs';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import {
  lostConnectionInvalidatesChallenge,
  prepare,
  record,
  refusesStaleBindings,
  rejectsUnsafeLogging,
  scopeSupersedesTheChallenge,
  steps,
  timeoutReleasesAccount,
  withCommand,
  type ChallengeRequest,
  type Step,
} from './privacy-request-challenge.proofs';
import { deferred } from './privacy-request-deferred.fixture';
import { changed, other, withPrivacyBench, type Bench } from './privacy-request.fixture';
import {
  provesCustodianDisconnect,
  reconcilesDisconnectedCommand,
} from './privacy-request-disconnect.proofs';
import { pauseAtConsumption, removeConsumptionPause } from './privacy-request-consumption.fixture';

async function insertStaff(sql: postgres.TransactionSql | postgres.Sql, subject: ChallengeRequest) {
  await sql`insert into public.user_roles (id, tenant_id, user_id, role)
    values (${randomUUID()}, ${other.tenant}, ${subject.user}, 'staff')`;
}

async function staffCount(sql: postgres.Sql, request: ChallengeRequest) {
  const [{ count }] = await sql<{ count: number }[]>`select count(*)::int as count
    from public.user_roles where user_id = ${request.user} and role <> 'member'`;
  return count;
}

async function holdsFirst(
  bench: Bench,
  step: Step,
  request: ChallengeRequest,
  writer: postgres.Sql,
  write: (tx: postgres.TransactionSql) => Promise<unknown>,
  commit: boolean
) {
  const locked = deferred<number>();
  const release = signal();
  const rollback = new Error('Roll back the synthetic writer');
  const first = writer
    .begin(async tx => {
      const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
      await write(tx);
      locked.resolve(pid);
      await release.promise;
      if (!commit) throw rollback;
    })
    .catch((error: unknown) => {
      if (error !== rollback) throw error;
    });
  try {
    const blocker = await Promise.race([
      locked.promise,
      first.then(() => {
        throw new Error('Writer ended before it acquired the lock');
      }),
    ]);
    await withCommand(bench, step, request, async command => {
      await Promise.race([
        waitForLockWaiters(bench.admin, blocker, 1),
        command.challenge.then(() =>
          assert.fail('Challenge arrived while the writer held the account')
        ),
      ]);
      release.resolve();
      await first;
      const nonce = await command.challenge;
      const found = await staffCount(bench.admin, request);
      assert.equal(found, Number(commit));
      const outcome = await record(bench.approver, request.number, step, nonce, found);
      assert.equal(outcome, commit ? 'STAFF_ACCOUNT' : 'ROLE_CHECK_CLEAR');
    });
  } finally {
    release.resolve();
    await first;
  }
}

async function writerFirst(bench: Bench, step: Step) {
  await runSequentially([false, true], async commit => {
    const request = await prepare(bench, step);
    await holdsFirst(bench, step, request, bench.second, tx => insertStaff(tx, request), commit);
    await assertNoReceipt(bench.admin, request.number);
  });
  await bench.admin`delete from public.user_roles where tenant_id = ${other.tenant} and role = 'staff'`;
}

async function commandHoldsFirst(
  bench: Bench,
  step: Step,
  request: ChallengeRequest,
  write: () => Promise<unknown>
) {
  const { admin, approver, second } = bench;
  await changed(admin, pauseAtConsumption, removeConsumptionPause, () =>
    withCommand(bench, step, request, async command => {
      const nonce = await command.challenge;
      const writer = write();
      void writer.catch(() => undefined);
      try {
        await waitForLockWaiters(admin, command.pid, 1);
        await second.begin(async tx => {
          const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
          await tx`select pg_advisory_xact_lock(446713)`;
          // The separate recorder has to commit while the command still owns the account lock.
          assert.equal(await record(approver, request.number, step, nonce, 0), 'ROLE_CHECK_CLEAR');
          await waitForLockWaiters(admin, pid, 2);
          const finishedEarly = await Promise.race([writer.then(() => true), delay(100, false)]);
          assert.equal(finishedEarly, false);
        });
      } finally {
        await admin`select pg_cancel_backend(${command.pid})`;
        await Promise.allSettled([command.finished, writer]);
      }
      await writer;
    })
  );
  await assertNoReceipt(admin, request.number);
}

async function commandFirst(bench: Bench, step: Step) {
  const request = await prepare(bench, step);
  await withDisposableClient(
    bench.url.toString(),
    { applicationName: 'privacy_grant_writer' },
    writer => commandHoldsFirst(bench, step, request, () => insertStaff(writer, request))
  );
  await bench.admin`delete from public.user_roles where tenant_id = ${other.tenant} and user_id = ${request.user}`;
}

async function k1LockOrder(bench: Bench, step: Step) {
  await seedK1(bench.admin);
  await bench.admin`insert into public.pilot_role_binding (legacy_role_writers_closed, tenant_id, branch_id)
    values (true, ${ids.pilot}, ${ids.branch})`;
  await withK1Login(bench.admin, bench.url, 'role_call', async writer => {
    const request = await prepare(bench, step, {
      tenant: ids.pilot,
      user: ids.member,
      email: `${ids.member}@example.invalid`,
    });
    const grant = async (sql: postgres.Sql | postgres.TransactionSql) => {
      assert.equal(await roleCommand(sql, { role: 'staff' }), true);
    };
    await holdsFirst(bench, step, request, writer, grant, false);
    await commandHoldsFirst(bench, step, request, () => grant(writer));
  });
}

export const proveBothSteps = (t: TestContext) => {
  const proofs = [
    ['writer-first visibility and rollback', writerFirst],
    ['command-first grant and concurrent recorder', commandFirst],
    ['K1 lock order', k1LockOrder],
    ['stale and cross-bound responses stay unusable', refusesStaleBindings],
    ['concurrent scope and null finding', scopeSupersedesTheChallenge],
    ['review locks the request before the answered command', reviewLocksFirst],
    ['answered command locks the request before review', answeredCommandLocksFirst],
    ['disconnect and old challenge', lostConnectionInvalidatesChallenge],
    ['custodian disconnect before and after recording', provesCustodianDisconnect],
    ['receipt reconciliation after a disconnected command', reconcilesDisconnectedCommand],
    ['statement timeout and released lock', timeoutReleasesAccount],
    ['unsafe logging settings', rejectsUnsafeLogging],
  ] as const;
  return runSequentially(steps, step =>
    runSequentially(proofs, ([name, proof]) =>
      t.test(`${step}: ${name}`, sub =>
        withPrivacyBench(sub, `privacy_${step}`, bench => proof(bench, step))
      )
    )
  );
};
