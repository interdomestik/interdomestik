import assert from 'node:assert/strict';
import { setTimeout as poll } from 'node:timers/promises';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { privacyCall } from './privacy-request-call.fixture';
import { changed, withoutText, type Bench, type Line } from './privacy-request.fixture';
import { quoteSqlLiteral } from './rls-test-connection';

type Change = (writer: postgres.Sql, reviewPid: number) => Promise<unknown>;
type Pause = { table: string; key?: string; change: Change };
const beforeLock = 447310;
const afterLock = 447311;

function waitForPause(admin: postgres.Sql, pid: number, lock: number) {
  const deadline = Date.now() + 4000;
  return checkPause();

  async function checkPause(): Promise<void> {
    const [{ waiting }] = await admin<{ waiting: boolean }[]>`
      select exists (select from pg_locks where pid = ${pid} and locktype = 'advisory'
        and classid = 0 and objid = ${lock}::oid and objsubid = 1 and not granted) as waiting`;
    if (waiting) return;
    await poll(20);
    if (Date.now() < deadline) return checkPause();
    assert.fail(`Review did not reach pause ${lock}`);
  }
}

export async function reviewAcrossChanges(
  { admin, second, operator }: Bench,
  number: string,
  before: Pause,
  after?: Change
): Promise<Line[]> {
  const marker = before.key ? `and new.row_key = array[${quoteSqlLiteral(before.key)}]` : '';
  const install = `create function test_pause_privacy_review() returns trigger language plpgsql as $$
    begin
      -- The disposable review connection retains this marker after the first build rolls back.
      if not exists (select from pg_locks where pid = pg_backend_pid() and locktype = 'advisory'
        and classid = 0 and objid = ${beforeLock}::oid and objsubid = 1 and granted) then
        perform pg_advisory_lock(${beforeLock}::bigint);
      end if;
      return null;
    end $$;
    create trigger test_pause_privacy_review after insert on privacy_scope_rows for each row
      when (new.request_id = ${quoteSqlLiteral(number)}
        and new.table_name = ${quoteSqlLiteral(before.table)} ${marker})
      execute function test_pause_privacy_review()`;
  const remove =
    'drop trigger test_pause_privacy_review on privacy_scope_rows; drop function test_pause_privacy_review()';
  const writer = await second.reserve();
  const changes: [number, Change][] = [[beforeLock, before.change]];
  if (after) changes.push([afterLock, after]);
  let lines: Line[] | undefined;

  async function run() {
    await runSequentially(changes, async ([lock]) => {
      await writer`select pg_advisory_lock(${lock}::bigint)`;
    });
    await privacyCall<Line>(
      operator,
      'review',
      { request: number },
      {
        whileRunning: async (pid, pending) => {
          try {
            await runSequentially(changes, async ([lock, change]) => {
              await Promise.race([
                waitForPause(admin, pid, lock),
                pending.then(() => assert.fail(`Review finished before pause ${lock}`)),
              ]);
              await change(writer, pid);
              await writer`select pg_advisory_unlock(${lock}::bigint)`;
            });
            lines = await pending;
          } finally {
            await writer`select pg_advisory_unlock_all()`;
            await Promise.allSettled([pending]);
          }
        },
      }
    );
  }

  try {
    await changed(admin, install, remove, () => {
      if (!after) return run();
      const anchor =
        "IF NOT FOUND THEN RAISE EXCEPTION 'RESULT_CHANGED' USING ERRCODE = 'P1318'; END IF;";
      return withoutText(
        admin,
        'public.privacy_review(text)',
        anchor,
        `${anchor}\n    PERFORM pg_advisory_xact_lock(${afterLock});`,
        run
      );
    });
    assert.ok(lines);
    return lines;
  } finally {
    await writer`select pg_advisory_unlock_all()`;
    writer.release();
  }
}
