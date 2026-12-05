import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { expect } from 'vitest';
import type { CommandFixture, Sql, Tx } from './commands.fixture';
import { verify, withCommandLocks } from './commands.fixture';
import {
  decide,
  seedAddressMapping,
  withDecisionLocks,
  type DecisionOperator,
} from './decision-operators.fixture';

assert.ok(process.env.VITEST, 'B2a consumption ordering requires the test runner');

export type Outcome = { ok: boolean; eligible?: boolean; status?: string; code?: string };
export type Action = {
  client: Sql;
  prepare: (tx: Tx) => Promise<void>;
  run: (tx: Tx) => Promise<Outcome>;
};

function signal<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

export async function orderedConsumption(
  f: CommandFixture,
  first: Action,
  second: Action,
  readerFirst: boolean
) {
  const held = signal<number>();
  const waiting = signal<number>();
  const release = signal<void>();
  let readerTx: Tx | undefined;
  const holder = first.client.begin(async tx => {
    await tx`set local statement_timeout='8s'`;
    await first.prepare(tx);
    const result = await first.run(tx);
    if (readerFirst) {
      expect(result).toEqual({ ok: true, eligible: true });
      readerTx = tx;
    }
    const [{ pid }] = await tx`select pg_backend_pid() as pid`;
    held.resolve(Number(pid));
    await release.promise;
    return result;
  });
  void holder.catch(held.reject);
  let waiter: Promise<Outcome> | undefined;
  try {
    const holderPid = await held.promise;
    waiter = second.client.begin(async tx => {
      await tx`set local statement_timeout='8s'`;
      const [{ pid }] = await tx`select pg_backend_pid() as pid`;
      waiting.resolve(Number(pid));
      await second.prepare(tx);
      return second.run(tx);
    }) as Promise<Outcome>;
    void waiter.catch(waiting.reject);
    const waiterPid = await waiting.promise;
    const deadline = performance.now() + 3000;
    let blocked = false;
    while (performance.now() < deadline) {
      const [row] =
        await f.runtime`select ${holderPid}::int=any(pg_blocking_pids(${waiterPid}::int)) as blocked`;
      if (row.blocked) {
        blocked = true;
        break;
      }
      await pause(5);
    }
    expect(blocked, 'the consumer and writer must share the same root lock').toBe(true);
    if (readerTx) expect(await first.run(readerTx)).toEqual({ ok: true, eligible: true });
    release.resolve();
    return await Promise.all([holder, waiter]);
  } finally {
    release.resolve();
    await Promise.allSettled([holder, ...(waiter ? [waiter] : [])]);
  }
}

export async function admitted(f: CommandFixture, o: DecisionOperator) {
  const finance = await withCommandLocks(f, tx => verify(f, tx));
  expect(finance).toMatchObject({ ok: true, status: 'verified' });
  await seedAddressMapping(f);
  expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toMatchObject({
    ok: true,
    status: 'approved',
  });
  return finance.versionId!;
}

export async function withdraw(f: CommandFixture, tx: Tx, version: string): Promise<Outcome> {
  const [{ digest }] = await tx`select encode(sha256(convert_to(jsonb_build_array(
    ${f.actor}::text,${f.tenant}::text,${f.row}::text,${version}::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] =
    await tx`select b2a.withdraw_finance(${f.actor},${f.tenant},${f.token},${f.row},${version},'consume-withdraw',${digest}) as result`;
  return result;
}

export async function revoke(f: CommandFixture, o: DecisionOperator, tx: Tx): Promise<Outcome> {
  const [{ digest }] = await tx`select encode(sha256(convert_to(jsonb_build_array(
    ${o.actor}::text,${f.tenant}::text,${f.list}::text,false,'approval_withdrawn'::text,null::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] =
    await tx`select b2a.revoke_list(${o.actor},${f.tenant},${o.token},${f.list},'approval_withdrawn','consume-revoke',${digest}) as result`;
  return result;
}
