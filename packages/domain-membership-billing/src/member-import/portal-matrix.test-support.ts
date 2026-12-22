import { PostgresJsPreparedQuery } from 'drizzle-orm/postgres-js';
import { expect, vi } from 'vitest';
import type { DisposableClient } from '../../../database/src/disposable-client';
import { asPrincipal } from '../../../database/test/wp09-import.fixture';
import {
  audit,
  decideDirect,
  directList,
  grant,
  insertTimedEvidence,
} from '../../../database/test/wp18-import.fixture';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureEvidence } from './fixture.server';
import { importMac } from './mac.server';
import { DIRECT, session, type Portal } from './portal-lane.test-support';
import { APPROVE, reviewFixture, type ReviewModule } from './portal-review-fixture.test-support';
import { decisionMac, type Scope } from './protocol.server';
import {
  runMatrix,
  showsOwn,
  summary,
  type MatrixCell,
  type MatrixStep,
  type Operation,
} from './recovery-matrix.test-support';

type World = {
  db: DisposableClient;
  observer: DisposableClient;
  staff: Portal;
  review: ReviewModule;
};
type Mark = readonly [number, MatrixStep];
/** A change before the first statement that matches, after the event listed before it. */
type Event = Readonly<{ before: RegExp; run: () => Promise<void> }>;
type Ask = MatrixCell['ask'];

/** Runs `before(n)` ahead of the nth statement of `ask`, on whatever connection it uses. */
const gate = {
  before: null as ((statement: number, text: string) => Promise<void>) | null,
  statements: 0,
  /** The text of each statement of the last request, and the SQLSTATE of each refused one. */
  texts: [] as string[],
  refused: [] as string[],
};
function watchStatements() {
  const { execute } = PostgresJsPreparedQuery.prototype;
  return vi.spyOn(PostgresJsPreparedQuery.prototype, 'execute').mockImplementation(async function (
    this: PostgresJsPreparedQuery<never>,
    ...values
  ) {
    if (!gate.before) return execute.apply(this, values);
    const { queryString } = this as unknown as { queryString: string };
    gate.texts.push(queryString);
    await gate.before((gate.statements += 1), queryString);
    try {
      return await execute.apply(this, values);
    } catch (error) {
      const { code, cause } = error as { code?: string; cause?: { code?: string } };
      gate.refused.push(code ?? cause?.code ?? 'none');
      throw error;
    }
  });
}

/** A new tenant for every cell, one prepared request, and changes on a second connection. */
async function openCell(world: World, portal: 'staff' | 'review', name: string) {
  const { db, observer } = world;
  const base = await reviewFixture(db, world.staff, world.review);
  const { s, fixture, live, as, upload, prepare, reviewer, submitted, load, choose } = base;
  const staffSide = portal === 'staff';
  const [actor, other] = staffSide ? [s.staff, base.peer] : [s.decider, s.other];
  const role = staffSide ? ('staff' as const) : ('tenant_admin' as const);
  const scopeOf = (by: string): Scope => ({
    tenant: s.tenant,
    entity: s.entity,
    actor: by,
    role,
    authority: session(s, by, role),
    provider: fixtureEvidence(fixture, live),
    mac: importMac(s.tenant)!,
  });
  const input = upload(DIRECT);
  const [group] = await prepareGroups(scopeOf(actor), input.bytes, new Date());
  const { digest, rows } = group;
  const column = staffSide ? 'submit' : 'decide';
  const first = s[column];

  let key: string;
  let listId = '';
  let operations: Record<string, Ask>;
  if (staffSide) {
    const mine = as(actor);
    const { retained, proof } = await prepare(mine, input);
    key = retained.key;
    operations = {
      list: () => mine.list({ page: 1 }),
      preview: () => mine.preview({ mode: 'new', ...input }),
      renew: () => mine.preview({ mode: 'renew', ...retained }),
      submit: () => mine.submit({ ...retained, proof, verified: true }),
      outcome: () => mine.outcome(retained),
    };
  } else {
    const mine = reviewer(actor);
    const [target] = await submitted(DIRECT);
    listId = target.listId;
    const { view } = await load(mine, target);
    const { retained, proof } = await choose(mine, target, APPROVE);
    key = retained.key;
    operations = {
      list: () => mine.list({ pendingPage: 1, historyPage: 1 }),
      load: () => mine.review({ mode: 'load', ...target }),
      prepare: () => mine.review({ mode: 'prepare', ...target, ...APPROVE, view }),
      renew: () => mine.review({ mode: 'renew', ...retained }),
      decide: () => mine.decide({ ...retained, proof, confirmed: true }),
      outcome: () => mine.outcome(retained),
    };
  }

  /** The SQLSTATE of each scheduled write that this request refused. */
  const waited: string[] = [];
  async function commit(by: string) {
    const [{ id: assignment }] = await observer`select id from membership_import_assignments
      where staff_user_id=${by} and source_key='direct' and revoked_at is null`;
    // An identical request keeps its key only under the assignment it was prepared with.
    const used = by === actor && assignment === first ? key : `matrix-${by}`;
    const file = scopeOf(by).mac('file', input.bytes);
    await asPrincipal(observer, { tenant: s.tenant, actor: by, role }, async tx => {
      await tx`set local lock_timeout='250ms'`;
      const lock = JSON.stringify(['wp18', s.tenant, column, used]);
      await tx`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      if (!staffSide) {
        const { entity } = s;
        const request = { operation: 'decide', entity, listId, key: used, digest } as const;
        const mac = decisionMac(scopeOf(by), { ...request, choice: 'approved' });
        await decideDirect(tx, s, listId, by, assignment, 'approved', used, mac);
        return;
      }
      const [{ alias, evidenceClass, ref, through }] = rows;
      const { list, receipt } = await directList(
        tx,
        s,
        { upload_key: used, upload_fingerprint: file, digest, submitted_by: by, verified_by: by },
        {
          email_alias_key: alias,
          evidence_class: evidenceClass,
          evidence_ref: ref,
          source_paid_through: through,
        }
      );
      const request_mac = submissionMac(scopeOf(by), used, file, [group], [null]);
      const own = { ...receipt, actor_id: by, assignment_id: assignment, request_mac };
      await insertTimedEvidence(tx, 'membership_import_receipts', { ...own, digest: list.digest });
      await audit(tx, own);
    }).catch((error: { code?: string; cause?: { code?: string } }) => {
      // The request holds the lock or the row, or its effect came first: this write is refused.
      const code = error.code ?? error.cause?.code;
      if (code !== '55P03' && code !== '23505') throw error;
      waited.push(code);
    });
  }
  async function change(step: MatrixStep) {
    if (step === 'own' || step === 'peer') return commit(step === 'own' ? actor : other);
    if (step === 'expire') throw new Error('The in-memory matrix covers the clock.');
    await observer`update membership_import_assignments
      set revoked_at=now(),revoked_by=${s.user} where id=${s[column]}`;
    if (step === 'replace')
      s[column] = await grant(observer, s, actor, staffSide ? 'import' : 'decision', 'direct');
  }

  /** Another person's individual reservation under the other source, outside the inventory. */
  async function reserveOutside() {
    const by = base.peer;
    const [{ id: assignment }] = await observer`select id from membership_import_assignments
      where staff_user_id=${by} and source_key='broker' and revoked_at is null`;
    await asPrincipal(observer, { tenant: s.tenant, actor: by, role: 'staff' }, async tx => {
      const alias = scopeOf(by).mac('alias', 'outside@example.test');
      const { receipt } = await directList(
        tx,
        s,
        { source_key: 'broker', submitted_by: by, verified_by: by },
        { email_alias_key: alias }
      );
      const own = { ...receipt, actor_id: by, assignment_id: assignment };
      await insertTimedEvidence(tx, 'membership_import_receipts', own);
      await audit(tx, own);
    });
  }

  let marks: readonly Mark[] = [];
  let events: readonly Event[] = [];
  let fired = 0;
  const cell: MatrixCell = {
    ask: async () => {
      Object.assign(gate, { statements: 0, texts: [], refused: [] });
      let next = 0;
      gate.before = async (statement, text) => {
        if (events[next]?.before.test(text)) {
          const { run } = events[next];
          next += 1;
          fired += 1;
          await run();
        }
        for (const [at, step] of marks)
          if (at === statement) {
            fired += 1;
            await change(step);
          }
      };
      try {
        return await operations[name]();
      } finally {
        gate.before = null;
      }
    },
    change,
    schedule: next => {
      marks = next;
      events = [];
      fired = 0;
    },
    fired: () => fired,
    receipts: async () => {
      const [found] = await observer`select count(*)::int as all,
        count(*) filter (where actor_id=${actor})::int as own,
        (select count(*)::int from membership_import_lists
          where tenant_id=${s.tenant} and digest=${digest}) as lists,
        coalesce((select max(decision) from membership_import_lists
          where tenant_id=${s.tenant} and digest=${digest}),'pending') as state,
        (select count(*)::int from audit_log where tenant_id=${s.tenant}
          and action like 'member_import.%') as audits,
        (select count(*)::int from membership_import_receipts where tenant_id=${s.tenant}) as every
        from membership_import_receipts
        where tenant_id=${s.tenant} and digest=${digest} and operation=${column}`;
      const twice = found.all > 1 || found.lists > 1 || found.audits !== found.every;
      return { own: found.own, all: found.all, twice, state: found.state };
    },
    faults: () => [],
  };
  const on = (...next: Event[]) => {
    events = next;
    fired = 0;
  };
  return { ...cell, on, waited: () => waited, reserveOutside, tenant: s.tenant, actor, role };
}
type OpenCell = Awaited<ReturnType<typeof openCell>>;

const LOCK = / as operation_lock/u;
const RECEIPT = /^insert into "membership_import_receipts"/u;
const DEFERRED = /^set constraints all immediate/u;
/** The lookup of a recorded upload, the last statement at which a submit may still find one. */
const UPLOAD = /^select "upload_key"/u;
/**
 * The statements of the attempt between which a replacement or a commit changes what it may still
 * do. Reads with their own lock run before and after the attempt, which ends with the deferred
 * check, so the last match up to that check counts.
 */
const COMMAND: Record<string, RegExp[]> = {
  submit: [LOCK, UPLOAD, /^insert into public.membership_import_lists/u, RECEIPT, DEFERRED],
  decide: [LOCK, / for update$/u, /^update "membership_import_lists"/u, RECEIPT, DEFERRED],
};

/** The place of each named boundary in the attempt, from a command that succeeds. */
async function boundaries(world: World, portal: 'staff' | 'review', name: string) {
  expect(await (await openCell(world, portal, name)).ask()).toMatchObject({ ok: true });
  const attempt = gate.texts.slice(0, gate.texts.findIndex(text => DEFERRED.test(text)) + 1);
  const at = COMMAND[name].map(
    text => attempt.map(found => text.test(found)).lastIndexOf(true) + 1
  );
  expect(at, `${name} boundaries`).not.toContain(0);
  expect(at, `${name} boundaries`).toEqual([...at].sort((left, right) => left - right));
  return at;
}

/** Replacement and commit at separate named boundaries of the two commands. */
async function separateBoundaries(world: World, faults: string[]) {
  let cells = 0;
  for (const [portal, name] of [
    ['staff', 'submit'],
    ['review', 'decide'],
  ] as const) {
    const at = await boundaries(world, portal, name);
    const pairs = at.flatMap((i, index) => at.slice(index + 1).map(j => [i, j] as const));
    for (const during of [
      ['replace', 'own'],
      ['replace', 'peer'],
      ['own', 'replace'],
    ] as const) {
      const open = () => openCell(world, portal, name);
      const found = await runMatrix(open, command, { from: [], during, pairs });
      expect(found.cells, `${portal} ${name} apart`).toBe(pairs.length);
      cells += found.cells;
      faults.push(...found.faults.map(fault => `${portal} ${name} apart ${during} ${fault}`));
    }
  }
  return cells;
}

/** The advisory lock of an attempt stops a write with the same key and no other one. */
async function operationKeys(world: World) {
  const [lock, upload] = await boundaries(world, 'staff', 'submit');
  for (const [label, marks, status, refused] of [
    // After the replacement the new upload carries its own key, so it commits at its boundary.
    ['another key', [[lock, 'replace'] as Mark, [upload, 'own'] as Mark], 'existing_upload', []],
    ['the same key', [[upload, 'own'] as Mark], 'recorded', ['55P03']],
  ] as const) {
    const cell = await openCell(world, 'staff', 'submit');
    cell.schedule(marks);
    expect(await cell.ask(), label).toMatchObject({ ok: true, value: { status } });
    expect(cell.fired(), label).toBe(marks.length);
    expect(cell.waited(), label).toEqual(refused);
    expect(await cell.receipts(), label).toMatchObject({ own: 1, all: 1, twice: false });
  }
}

/** The receipt policy and the deferred check each refuse a command on their own. */
async function refusals(world: World) {
  // Only a decision that passed its last check reports every later refusal as open.
  for (const [portal, name, answer] of [
    ['staff', 'submit', 'conflict'],
    ['review', 'decide', 'unknown'],
  ] as const)
    for (const [before, code] of [
      [RECEIPT, '42501'],
      [DEFERRED, '23514'],
    ] as const) {
      const cell = await openCell(world, portal, name);
      cell.on({ before, run: () => cell.change('replace') });
      const label = `${portal} ${name} ${code}`;
      expect(await cell.ask(), label).toEqual({ ok: false, code: answer });
      expect(cell.fired(), label).toBe(1);
      expect(gate.refused[0], label).toBe(code);
      const nothing = { own: 0, all: 0, twice: false, state: 'pending' };
      expect(await cell.receipts(), label).toEqual(nothing);
      cell.on();
      expect(await cell.ask(), `${label} retry`).toEqual({ ok: false, code: 'conflict' });
      expect(await cell.receipts(), `${label} retry`).toEqual(nothing);
    }
}

/** A reservation outside the inventory, committed before, at the locked check and after the write. */
async function outsideReservation(world: World) {
  const shown = await openCell(world, 'review', 'load');
  await shown.reserveOutside();
  expect(await shown.ask()).toMatchObject({
    ok: true,
    value: { status: 'pending', evidence: { approval: 'unavailable' } },
  });
  const early = async (cell: OpenCell) => cell.reserveOutside();
  const during = (before: RegExp) => async (cell: OpenCell) =>
    cell.on({ before, run: cell.reserveOutside });
  for (const [label, prepare, code] of [
    ['before the decision', early, 'stale'],
    ['at the locked check', during(/ for update$/u), 'stale'],
    ['after the write', during(RECEIPT), 'unknown'],
  ] as const) {
    const cell = await openCell(world, 'review', 'decide');
    await prepare(cell);
    expect(await cell.ask(), label).toEqual({ ok: false, code });
    expect(cell.fired(), label).toBe(label === 'before the decision' ? 0 : 1);
    expect(await cell.receipts(), label).toMatchObject({ all: 0, state: 'pending' });
  }
}

/** What the exact predicate leaves out in PostgreSQL, and what a replacement shows again. */
async function livePredicate(world: World) {
  const cell = await openCell(world, 'review', 'list');
  await cell.change('own');
  await cell.change('replace');
  const { tenant, actor, role } = cell;
  await asPrincipal(world.observer, { tenant, actor, role }, async tx => {
    const [{ exact, weakened }] = await tx`select
      count(*) filter (where revoked_at is null and valid_until > statement_timestamp())::int
        as exact,
      count(*) filter (where revoked_at is null or valid_until > statement_timestamp())::int
        as weakened
      from membership_import_assignments
      where staff_user_id=${actor} and capacity='decision' and source_key='direct'`;
    expect({ exact, weakened }).toEqual({ exact: 1, weakened: 2 });
  });
  expect(await cell.ask()).toMatchObject({
    ok: true,
    value: { pending: [], history: [{ current: 'approved', own: null }] },
  });
}

const read: Operation = { keyed: false, writes: false };
const attempt: Operation = { keyed: true, writes: false };
const command: Operation = { keyed: true, writes: true };
const OPERATIONS = [
  ['staff', 'list', read],
  ['staff', 'preview', read],
  ['staff', 'renew', attempt],
  ['staff', 'submit', command],
  ['staff', 'outcome', attempt],
  ['review', 'list', read],
  ['review', 'load', read],
  ['review', 'prepare', read],
  ['review', 'renew', attempt],
  ['review', 'decide', command],
  ['review', 'outcome', attempt],
] as const;

/** The recovery matrix over the real policies, locks and constraints. */
export async function portalMatrix(world: World) {
  const watch = watchStatements();
  const faults: string[] = [];
  let cells = 0;
  try {
    for (const [portal, name, operation] of OPERATIONS) {
      const run = async (from: MatrixStep[], during: [MatrixStep, MatrixStep?]) => {
        const open = () => openCell(world, portal, name);
        const found = await runMatrix(open, operation, { from, during });
        expect(found.cells, `${portal} ${name}`).toBeGreaterThan(5);
        cells += found.cells;
        faults.push(...found.faults.map(fault => `${portal} ${name} ${from} ${during} ${fault}`));
        return found.answers;
      };
      const compare = (own: Set<string>, peer: Set<string>) => {
        for (const answer of own)
          if (!showsOwn(answer) && !peer.has(answer))
            faults.push(`${portal} ${name} tells own from peer | ${answer}`);
      };
      compare(await run(['own'], ['replace']), await run(['peer'], ['replace']));
      compare(await run([], ['own', 'replace']), await run([], ['peer', 'replace']));
      await run([], ['replace', 'own']);
    }
    cells += await separateBoundaries(world, faults);
    await operationKeys(world);
    await refusals(world);
    await outsideReservation(world);
    await livePredicate(world);
  } finally {
    watch.mockRestore();
  }
  process.stdout.write(`recovery matrix on PostgreSQL, cells: ${cells}\n`);
  expect(summary(faults)).toEqual({});
}
