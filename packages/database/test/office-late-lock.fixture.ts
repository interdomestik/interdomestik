import assert from 'node:assert/strict';
import type postgres from 'postgres';

import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { seedK1Session } from './k1-role-writer.fixture';
import { skopjeDay, type OfficeActor } from './office-registration.fixture';

/** How a contended command ended: its value, or the driver's error. */
export type Outcome<T> = Readonly<{ value?: T; error?: { code?: string; message?: string } }>;

/** A foreign holder's lock and what happens to its transaction when the wait ends. */
export type Holder = Readonly<{
  on: postgres.Sql;
  hold: (tx: postgres.TransactionSql) => Promise<unknown>;
  end: 'commit' | 'rollback';
}>;

/** Every office command writes its audit row last, so this wait follows all its other writes. */
export const lockAudit = (tx: postgres.TransactionSql) =>
  tx`LOCK TABLE audit_log IN SHARE ROW EXCLUSIVE MODE`;
export const auditHolder = (on: postgres.Sql): Holder => ({ on, hold: lockAudit, end: 'commit' });

export const expiredScope = { code: 'PO103', message: 'Office scope expired while waiting' };
export const expiredSession = { code: 'PO103', message: 'Office live session required' };

/** A database timestamp `lead` from now, kept as text so no precision is lost in the driver. */
export async function deadlineIn(observer: postgres.Sql, lead: string) {
  const [row] = await observer<{ deadline: string }[]>`
    SELECT (clock_timestamp() + ${lead}::interval)::text AS deadline`;
  assert.ok(row);
  return row.deadline;
}

async function assertBefore(observer: postgres.Sql, deadline: string) {
  const [row] = await observer<{ live: boolean }[]>`
    SELECT clock_timestamp() < ${deadline}::text::timestamptz AS live`;
  assert.equal(row?.live, true, 'the caller must still be live when its wait is observed');
}

async function passDeadline(observer: postgres.Sql, deadline: string) {
  await observer`SELECT pg_sleep_until(${deadline}::text::timestamptz + interval '20 milliseconds')`;
  const [row] = await observer<{ passed: boolean }[]>`
    SELECT clock_timestamp() >= ${deadline}::text::timestamptz AS passed`;
  assert.equal(row?.passed, true, 'the deadline must pass before the holder is released');
}

/**
 * Runs `contend` against a lock held on a dedicated connection. The observer proves that the wait
 * is on that backend, then either the database clock crosses `deadline` or, without one, the
 * holder ends inside the window. A contender that settles before its wait is observed fails. A
 * rolled-back holder rejects only after the driver has completed ROLLBACK.
 */
export async function whileBlocked<T>(
  observer: postgres.Sql,
  holder: Holder,
  contend: () => Promise<T>,
  deadline?: string
): Promise<Outcome<T>> {
  const held = signal();
  const release = signal();
  const undone = new Error('office fixture holder rolled back');
  let pid = 0;
  const holding = holder.on
    .begin(async tx => {
      pid = (await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]?.pid ?? 0;
      await holder.hold(tx);
      held.resolve();
      await release.promise;
      if (holder.end === 'rollback') throw undone;
    })
    .then(
      () => undefined,
      (error: unknown) => error
    );
  let pending: Promise<Outcome<T>> | undefined;
  try {
    await Promise.race([
      held.promise,
      holding.then(error => {
        throw error;
      }),
    ]);
    assert.ok(pid > 0, 'missing holder backend');
    pending = contend().then(
      value => ({ value }),
      (error: Outcome<T>['error']) => ({ error })
    );
    await Promise.race([
      waitForLockWaiters(observer, pid, 1),
      pending.then(outcome =>
        assert.fail(`the contender settled before its wait: ${outcome.error?.message ?? 'applied'}`)
      ),
    ]);
    if (deadline !== undefined) {
      await assertBefore(observer, deadline);
      await passDeadline(observer, deadline);
    }
    release.resolve();
    assert.equal(await holding, holder.end === 'rollback' ? undone : undefined);
    return await pending;
  } finally {
    release.resolve();
    await Promise.allSettled([holding, pending]);
  }
}

export function assertRefused(outcome: Outcome<unknown>, expected: typeof expiredScope) {
  assert.deepEqual({ code: outcome.error?.code, message: outcome.error?.message }, expected);
}

/** Moves the actor's session to an absolute expiry before its command takes the row lock. */
export async function expireSessionAt(admin: postgres.Sql, session: string, deadline: string) {
  const moved = await admin`UPDATE "session"
    SET "expiresAt" = ${deadline}::text::timestamptz AT TIME ZONE 'UTC' WHERE id = ${session} RETURNING id`;
  assert.equal(moved.length, 1);
}

/** Replaces the actor's session row with a live one under the same ID. */
export async function renewSession(admin: postgres.Sql, actor: OfficeActor) {
  await admin`DELETE FROM "session" WHERE id = ${actor.session}`;
  await seedK1Session(admin, actor.id, actor.session);
}

/** The scope's own deadline, once the clock is `lead` before it. */
export async function nearScopeDeadline(observer: postgres.Sql, scope: string, lead: string) {
  const [row] = await observer<{ deadline: string }[]>`
    SELECT valid_until::text AS deadline FROM office_registration_scopes WHERE id = ${scope}::uuid`;
  assert.ok(row);
  await observer`SELECT pg_sleep_until(${row.deadline}::text::timestamptz - ${lead}::interval)`;
  return row.deadline;
}

export async function submissionFor(admin: postgres.Sql, registration: string, email: string) {
  return {
    registrationId: registration,
    expectedRevision: 0,
    memberName: 'Synthetic Office Member',
    memberEmail: email,
    evidenceClass: 'receipt',
    evidenceRef: `receipt:${registration}`,
    sourcePaidThrough: await skopjeDay(admin, 30),
  };
}
