import { setTimeout as pause } from 'node:timers/promises';
import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import type { CommandFixture, Sql, Tx } from './__tests__/commands.fixture';
import {
  decide,
  seedAddressMapping,
  withDecisionOperator,
} from './__tests__/decision-operators.fixture';
import type { DecisionOperator } from './__tests__/decision-operators.fixture';
import { installFinanceWithdrawal } from './__tests__/finance-withdrawal.test-support';

usePriorPaidCommandTemplate();

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

async function rootLock(f: CommandFixture, tx: Tx) {
  const root = JSON.stringify(['wp07:eligibility:source', f.tenant, f.list]);
  await tx`select pg_advisory_xact_lock(hashtextextended(${root},0))`;
}

async function decisionLocks(f: CommandFixture, o: DecisionOperator, tx: Tx) {
  const [{ prepared }] =
    await tx`select b2a.prepare(${tx.array([o.assignment])}::text[],${tx.array([f.list])}::text[],'{}'::text[]) as prepared`;
  expect(prepared).toEqual({ ok: true });
}

async function financeLocks(f: CommandFixture, tx: Tx) {
  const [{ prepared }] =
    await tx`select b2a.prepare(${tx.array([f.designation])}::text[],${tx.array([f.list])}::text[],'{}'::text[]) as prepared`;
  expect(prepared).toEqual({ ok: true });
}

type TransactionWork<T> = {
  client: Sql;
  lock: (tx: Tx) => Promise<void>;
  run: (tx: Tx) => Promise<T>;
};

async function orderedTransactions<A, B>(
  f: CommandFixture,
  first: TransactionWork<A>,
  second: TransactionWork<B>
): Promise<[A, B]> {
  const holderReady = deferred<number>();
  const waiterReady = deferred<number>();
  const release = deferred<void>();
  const holder = first.client.begin(async tx => {
    await tx`set local statement_timeout='8s'`;
    await first.lock(tx);
    const result = await first.run(tx);
    const [{ pid }] = await tx`select pg_backend_pid() as pid`;
    holderReady.resolve(Number(pid));
    await release.promise;
    return result;
  });
  void holder.catch(holderReady.reject);
  let waiter: Promise<B> | undefined;
  try {
    const holderPid = await holderReady.promise;
    waiter = second.client.begin(async tx => {
      await tx`set local statement_timeout='8s'`;
      const [{ pid }] = await tx`select pg_backend_pid() as pid`;
      waiterReady.resolve(Number(pid));
      await second.lock(tx);
      return second.run(tx);
    }) as Promise<B>;
    void waiter.catch(waiterReady.reject);
    const waiterPid = await waiterReady.promise;
    const deadline = performance.now() + 3000;
    let blocked = false;
    while (performance.now() < deadline) {
      const [observed] =
        await f.runtime`select ${holderPid}::int = any(pg_blocking_pids(${waiterPid}::int)) as blocked`;
      if (observed.blocked) {
        blocked = true;
        break;
      }
      await pause(5);
    }
    expect(blocked, 'the waiting command must block behind the named transaction').toBe(true);
    release.resolve();
    return (await Promise.all([holder, waiter])) as [A, B];
  } finally {
    release.resolve();
    await Promise.allSettled([holder, ...(waiter ? [waiter] : [])]);
  }
}

async function prepare(f: CommandFixture) {
  const result = await withCommandLocks(f, tx => verify(f, tx));
  expect(result).toMatchObject({ ok: true, status: 'verified' });
  await seedAddressMapping(f);
  return result.versionId!;
}

async function countOutcomes(f: CommandFixture) {
  const [result] = await f.db`select
    (select count(*)::int from public.membership_prior_paid_list_revisions where list_id=${f.list} and revision=1) as approvals,
    (select count(*)::int from b2a.row_versions where list_id=${f.list} and row_revision=1) as rows,
    (select count(*)::int from b2a.row_versions where list_id=${f.list} and row_revision=2) as row_tombstones,
    (select count(*)::int from b2a.finance_versions where list_id=${f.list} and revision=2) as finance_tombstones`;
  return result;
}

async function withdraw(f: CommandFixture, tx: Tx, version: string) {
  const [{ digest }] = await tx`select encode(sha256(convert_to(jsonb_build_array(
    ${f.actor}::text,${f.tenant}::text,${f.row}::text,${version}::text)::text,'UTF8')),'hex') as digest`;
  const [{ result }] = await tx`select b2a.withdraw_finance(${f.actor},${f.tenant},${f.token},
    ${f.row},${version},'concurrent-withdrawal',${digest}) as result`;
  return result as { ok: boolean; status?: string; code?: string };
}

const integration = it.runIf(process.env.BILLING_RLS_INTEGRATION === '1');

integration(
  'B2a competing approvals serialize one B1 event and one admitted row',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        await prepare(f);
        const [first, second] = await orderedTransactions(
          f,
          {
            client: o.client,
            lock: tx => decisionLocks(f, o, tx),
            run: tx => decide(f, o, tx, true, 'first'),
          },
          {
            client: o.client,
            lock: tx => decisionLocks(f, o, tx),
            run: tx => decide(f, o, tx, true, 'second'),
          }
        );
        expect(first).toMatchObject({ ok: true, status: 'approved' });
        expect(second).toEqual({ ok: false, code: 'terminal' });
        expect(await countOutcomes(f)).toEqual({
          approvals: 1,
          rows: 1,
          row_tombstones: 0,
          finance_tombstones: 0,
        });
        expect(await f.db`select command from b2a.receipts where command='approve'`).toHaveLength(
          1
        );
        expect(await f.db`select command from b2a.audit where command='approve'`).toHaveLength(1);
      })
    );
  },
  30000
);

integration.for(['assignment', 'role'] as const)(
  'B2a a waiting decision rereads its revoked %s after the authority lock',
  { timeout: 30000 },
  async (revoked, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        await prepare(f);
        const [, denied] = await orderedTransactions(
          f,
          {
            client: f.db,
            lock: async tx => {
              await tx`select pg_advisory_xact_lock(hashtextextended(${'authority:' + o.assignment},0))`;
              await rootLock(f, tx);
            },
            run: async tx => {
              if (revoked === 'assignment')
                await tx`update public.membership_import_assignments set revoked_at=clock_timestamp(),revoked_by=${f.actor} where id=${o.assignment}`;
              else await tx`update public."user" set role='member' where id=${o.actor}`;
            },
          },
          { client: o.client, lock: tx => decisionLocks(f, o, tx), run: tx => decide(f, o, tx) }
        );
        expect(denied).toEqual({ ok: false, code: 'forbidden' });
        expect(await countOutcomes(f)).toEqual({
          approvals: 0,
          rows: 0,
          row_tombstones: 0,
          finance_tombstones: 0,
        });
        expect(await f.db`select command from b2a.receipts where command='approve'`).toHaveLength(
          0
        );
        expect(await f.db`select command from b2a.audit where command='approve'`).toHaveLength(0);
      })
    );
  }
);

integration.for(['approval', 'withdrawal'] as const)(
  'B2a Finance withdrawal is terminal when %s holds the root first',
  { timeout: 30000 },
  async (firstCommand, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        const version = await prepare(f);
        await installFinanceWithdrawal(f.db, f.owner);
        await f.db`grant execute on function b2a.withdraw_finance(text,text,text,text,text,text,text) to ${f.db(f.operator)}`;
        const approval = {
          client: o.client,
          lock: (tx: Tx) => decisionLocks(f, o, tx),
          run: (tx: Tx) => decide(f, o, tx),
        };
        const withdrawal = {
          client: f.finance,
          lock: (tx: Tx) => financeLocks(f, tx),
          run: (tx: Tx) => withdraw(f, tx, version),
        };
        const outcomes =
          firstCommand === 'approval'
            ? await orderedTransactions(f, approval, withdrawal)
            : await orderedTransactions(f, withdrawal, approval);
        const approved = outcomes[firstCommand === 'approval' ? 0 : 1];
        const withdrawn = outcomes[firstCommand === 'withdrawal' ? 0 : 1];
        expect(withdrawn).toMatchObject({ ok: true, status: 'revoked' });
        expect(approved).toMatchObject(
          firstCommand === 'approval'
            ? { ok: true, status: 'approved' }
            : { ok: false, code: 'invalid' }
        );
        expect(await countOutcomes(f)).toEqual({
          approvals: firstCommand === 'approval' ? 1 : 0,
          rows: firstCommand === 'approval' ? 1 : 0,
          row_tombstones: firstCommand === 'approval' ? 1 : 0,
          finance_tombstones: 1,
        });
        const [eligible] =
          await f.db`select exists(select from b2a.row_versions r where r.list_id=${f.list} and r.row_revision=1
        and not exists(select from b2a.row_versions t where t.list_id=r.list_id and t.import_row_id=r.import_row_id and t.row_revision=2)
        and not exists(select from b2a.finance_versions t where t.list_id=r.list_id and t.import_row_id=r.import_row_id and t.revision=2)) as value`;
        expect(eligible.value).toBe(false);
      })
    );
  }
);
