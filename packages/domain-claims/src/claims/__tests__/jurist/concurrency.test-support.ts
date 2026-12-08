import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import type postgres from 'postgres';
import { juristLockKey, type JuristTransaction } from './reader.test-support';

export function signal<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

export async function mutateJuristScope(
  writer: postgres.Sql,
  tenants: readonly string[],
  work: (tx: JuristTransaction) => Promise<void>,
  beforeLock?: (pid: number) => void
) {
  await writer.begin('isolation level read committed', async tx => {
    const [{ pid }] = await tx<{ pid: number }[]>`select pg_backend_pid() as pid`;
    beforeLock?.(pid);
    await tx`set local lock_timeout='5s'`;
    for (const tenant of [...new Set(tenants)].sort()) {
      await tx`select pg_advisory_xact_lock(hashtextextended(${juristLockKey(tenant)},0))`;
    }
    await work(tx);
  });
}

export async function waitForAdvisoryWait(admin: postgres.Sql, pid: number) {
  const deadline = performance.now() + 2_000;
  while (performance.now() < deadline) {
    const [{ waiting }] = await admin<{ waiting: boolean }[]>`select exists(select 1 from pg_locks
      where pid=${pid} and locktype='advisory' and not granted) as waiting`;
    if (waiting) return;
    await setImmediate();
  }
  assert.fail('Expected the other PostgreSQL connection to wait on the advisory lock');
}
