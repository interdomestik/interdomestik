import assert from 'node:assert/strict';
import { setTimeout as poll } from 'node:timers/promises';
import type postgres from 'postgres';

type Row = Record<string, unknown>;
type Counts = Readonly<Record<'journal' | 'fences' | 'approvals' | 'periods', number>>;

/** Every row attributable to one registration, and the scratch database's approval effects. */
export type OfficeEffects = Readonly<{
  registration: Row;
  receipts: readonly Row[];
  audits: readonly Row[];
  lists: readonly Row[];
  rows: readonly Row[];
  journal: readonly Row[];
  fences: number;
  approvals: number;
  periods: number;
}>;

type Write = Readonly<{
  operation: string;
  revision: number;
  state: string;
  decision: string | null;
  added: Partial<Counts>;
}>;

const counts = (effects: OfficeEffects) => ({
  receipts: effects.receipts.length,
  audits: effects.audits.length,
  lists: effects.lists.length,
  rows: effects.rows.length,
  journal: effects.journal.length,
  fences: effects.fences,
  approvals: effects.approvals,
  periods: effects.periods,
});

/** One state change, one receipt, one audit row and exactly the write's own further rows. */
export function assertOneEffect(before: OfficeEffects, after: OfficeEffects, write: Write) {
  const { operation, state, decision, added } = write;
  const revision = write.revision + 1;
  const base = counts(before);
  assert.deepEqual(counts(after), {
    ...base,
    receipts: base.receipts + 1,
    audits: base.audits + 1,
    journal: base.journal + (added.journal ?? 0),
    fences: base.fences + (added.fences ?? 0),
    approvals: base.approvals + (added.approvals ?? 0),
    periods: base.periods + (added.periods ?? 0),
  });
  assert.equal(before.registration.revision, write.revision);
  assert.deepEqual([after.registration.state, after.registration.revision], [state, revision]);
  assert.deepEqual(
    after.lists.map(list => list.decision),
    [decision]
  );
  assert.equal(after.receipts.filter(receipt => receipt.operation === operation).length, 1);
  const audits = after.audits.filter(row => row.action === `office_registration.${operation}`);
  assert.deepEqual(
    audits.map(({ metadata }) => {
      const written = metadata as Row;
      return [written.state, written.revision];
    }),
    [[state, revision]]
  );
}

/** One waiting backend, its login and the backends that block it directly. */
type LockWait = Readonly<{ pid: number; login: string; blockers: readonly number[] }>;
type Order = Readonly<{ holder: number; first: string; second: string }>;

/** The first login waits on the holder, and only that backend blocks the second login. */
export function queuesDirectly(waits: readonly LockWait[], { holder, first, second }: Order) {
  const [ahead, ...others] = waits.filter(wait => wait.login === first);
  const behind = waits.filter(wait => wait.login === second);
  return (
    ahead !== undefined &&
    others.length === 0 &&
    ahead.blockers.includes(holder) &&
    behind.length === 1 &&
    behind[0]!.blockers.length > 0 &&
    behind[0]!.blockers.every(pid => pid === ahead.pid)
  );
}

export async function loginOf(client: postgres.Sql) {
  const [row] = await client<{ login: string }[]>`SELECT current_user::text AS login`;
  assert.ok(row);
  return row.login;
}

/** Counting the holder's descendants would also accept two independent waiters. */
export async function waitForDirectQueue(observer: postgres.Sql, order: Order) {
  const deadline = Date.now() + 5000;
  const check = async (): Promise<void> => {
    const waits = await observer<LockWait[]>`
      SELECT * FROM (SELECT pid, usename::text AS login, pg_blocking_pids(pid) AS blockers
        FROM pg_stat_activity WHERE datname = current_database()) waiting
      WHERE cardinality(blockers) > 0`;
    if (queuesDirectly(waits, order)) return;
    assert.ok(Date.now() < deadline, `no direct queue: ${JSON.stringify(waits)}`);
    await poll(20);
    return check();
  };
  await check();
}

/** What `waitForLockWaiters` counts: every backend reachable from the holder. */
function descendants(waits: readonly LockWait[], holder: number) {
  const reached = new Set([holder]);
  for (let size = 0; size !== reached.size;) {
    size = reached.size;
    for (const wait of waits)
      if (wait.blockers.some(pid => reached.has(pid))) reached.add(wait.pid);
  }
  return reached.size - 1;
}

/** In-memory controls: each bad state passes the former assertion and fails the present one. */
export function proveWaitAssertions() {
  const suspend = {
    operation: 'suspend',
    revision: 3,
    state: 'suspended',
    decision: 'approved',
    added: { journal: 1 },
  };
  const audit = {
    action: 'office_registration.suspend',
    metadata: { state: 'suspended', revision: 4 },
  };
  const before: OfficeEffects = {
    registration: { state: 'registered', revision: 3 },
    receipts: [],
    audits: [],
    lists: [{ decision: 'approved' }],
    rows: [{}],
    journal: [{}],
    fences: 1,
    approvals: 1,
    periods: 1,
  };
  const receipt = { operation: 'suspend' };
  const once: OfficeEffects = {
    ...before,
    registration: { state: 'suspended', revision: 4 },
    receipts: [receipt],
    audits: [audit],
    journal: [{}, {}],
  };
  assertOneEffect(before, once, suspend);
  for (const wrong of [
    { audits: [audit, audit] },
    { audits: [] },
    { receipts: [receipt, receipt] },
    { journal: [{}, {}, {}] },
    { periods: 2 },
    { registration: { state: 'suspended', revision: 5 } },
    { registration: before.registration },
  ]) {
    const committed = { ...once, ...wrong };
    const replayed = structuredClone(committed);
    assert.deepEqual(replayed, committed, 'an unchanged replay hid the wrong first effect');
    assert.throws(() => assertOneEffect(before, committed, suspend), assert.AssertionError);
  }

  const order = { holder: 1, first: 'office', second: 'k1' };
  const office = { pid: 2, login: 'office', blockers: [1] };
  const queued = [office, { pid: 3, login: 'k1', blockers: [2] }];
  const independent = [office, { pid: 3, login: 'k1', blockers: [1] }];
  assert.deepEqual([descendants(queued, 1), descendants(independent, 1)], [2, 2]);
  assert.equal(queuesDirectly(queued, order), true);
  for (const waits of [
    independent,
    [office],
    [office, { pid: 3, login: 'k1', blockers: [2, 1] }],
    [office, { pid: 4, login: 'other', blockers: [1] }, { pid: 3, login: 'k1', blockers: [4] }],
  ])
    assert.equal(queuesDirectly(waits, order), false);
}
