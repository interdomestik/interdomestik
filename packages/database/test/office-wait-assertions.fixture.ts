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
  /** The membership periods of the registration's own mailbox. */
  coverage: readonly Row[];
  fences: number;
  approvals: number;
  periods: number;
  /** `fulfillmentEffects` of the registration. */
  fulfillment: Readonly<Record<string, number>>;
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

/** Approval's member, sign-in fence, period, journal and roster use, each written once. */
export const once = {
  journal: 1,
  approvals: 1,
  consumed: 1,
  profiles: 1,
  fences: 1,
  periods: 1,
  bound: 1,
  audits: 1,
  receipts: 1,
};

/** One state change, one receipt, one audit row and exactly the write's own further rows. */
export function assertCounts(before: OfficeEffects, after: OfficeEffects, write: Write) {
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

const fulfilled = (effects: OfficeEffects) =>
  effects.rows.filter(row => row.fulfillment_state === 'fulfilled');
const events = (effects: OfficeEffects) => effects.journal.map(row => row.event_kind);

/**
 * The content behind the counts. K1 already binds the member to the import row, so only the row's
 * own state and period reference show that approval fulfilled it.
 */
function assertContent(before: OfficeEffects, after: OfficeEffects, { operation }: Write) {
  if (operation !== 'approve_and_fulfill') {
    const added = operation === 'suspend' ? ['revoked'] : [];
    assert.deepEqual(events(after), [...events(before), ...added]);
    assert.deepEqual(fulfilled(after), fulfilled(before), 'only approval fulfills a row');
    assert.deepEqual(after.coverage, before.coverage);
    assert.deepEqual(after.fulfillment, {
      ...before.fulfillment,
      journal: (before.fulfillment.journal ?? 0) + added.length,
    });
    return;
  }
  assert.deepEqual(events(after), ['approved']);
  assert.deepEqual(after.fulfillment, once);
  assert.deepEqual([before.coverage.length, fulfilled(before).length], [0, 0]);
  const [period, ...others] = after.coverage;
  assert.ok(period && others.length === 0, 'one new membership period');
  const { registration } = after;
  assert.deepEqual(
    [registration.period_id, registration.member_user_id],
    [period.id, period.member_user_id]
  );
  assert.deepEqual(
    fulfilled(after).map(row => [row.id, row.member_user_id, row.period_origin_ref]),
    [[registration.row_id, period.member_user_id, `period:${String(period.id)}`]]
  );
}

/** Every write of one command, by count and by content. */
export function assertOneEffect(before: OfficeEffects, after: OfficeEffects, write: Write) {
  assertCounts(before, after, write);
  assertContent(before, after, write);
}

/** One waiting backend, its login and the backends that block it directly. */
export type LockWait = Readonly<{ pid: number; login: string; blockers: readonly number[] }>;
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
