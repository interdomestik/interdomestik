import { expect } from 'vitest';
import { runSequentially } from '../../../../database/test/in-order';
import { asPrincipal } from '../../../../database/test/wp09-import.fixture';
import {
  CHECK,
  COMMAND,
  LOCK,
  RECEIPT,
  TARGET,
  UPLOAD,
  type Boundary,
  type Mark,
} from '../matrix-boundaries.test-support';
import { namedPairs } from './matrix-pairs.test-support';
import {
  gate,
  openCell,
  watchStatements,
  type OpenCell,
  type World,
} from './portal-matrix-cell.test-support';
import {
  runMatrix,
  showsOwn,
  summary,
  type MatrixStep,
  type Operation,
} from './recovery-matrix.test-support';
import { installTimingHooks } from './wp18-timing-hooks.test-support';
import { timedGroup, timedPhase } from './wp18-timing.test-support';

installTimingHooks();

/** Every named boundary is one statement of an attempt that succeeds, in the order of its name. */
async function boundaries(world: World) {
  const commands = [
    ['staff', 'submit'],
    ['review', 'decide'],
  ] as const;
  await runSequentially(commands, async ([portal, name]) => {
    const cell = await openCell(world, portal, name);
    expect(await cell.ask()).toMatchObject({ ok: true });
    const kinds = gate.follow.attempt.flatMap(text =>
      COMMAND[name].filter(boundary => boundary.text.test(text)).map(boundary => boundary.name)
    );
    expect(kinds, `${name} boundaries`).toEqual(COMMAND[name].map(boundary => boundary.name));
  });
}

/** The advisory lock of an attempt stops a write with the same key and no other one. */
async function operationKeys(world: World) {
  const keys = [
    // After the replacement the new upload carries its own key, so it commits at its boundary.
    ['another key', [[LOCK, 'replace'] as Mark, [UPLOAD, 'own'] as Mark], 'existing_upload', []],
    ['the same key', [[UPLOAD, 'own'] as Mark], 'recorded', ['55P03']],
  ] as const;
  await runSequentially(keys, async ([label, marks, status, refused]) => {
    const cell = await openCell(world, 'staff', 'submit');
    cell.schedule(marks);
    expect(await cell.ask(), label).toMatchObject({ ok: true, value: { status } });
    expect(cell.fired(), label).toBe(marks.length);
    expect(cell.waited(), label).toEqual(refused);
    expect(await cell.receipts(), label).toMatchObject({ own: 1, all: 1, twice: false });
  });
}

/** The receipt policy and the deferred check each refuse a command on their own. */
async function refusals(world: World) {
  // Only a decision that passed its last check reports every later refusal as open.
  const commands = [
    ['staff', 'submit', 'conflict'],
    ['review', 'decide', 'unknown'],
  ] as const;
  const stops = [
    [RECEIPT, '42501'],
    [CHECK, '23514'],
  ] as const;
  await runSequentially(commands, ([portal, name, answer]) =>
    runSequentially(stops, async ([before, code]) => {
      const cell = await openCell(world, portal, name);
      cell.on({ before, run: () => cell.change('replace') });
      const label = `${portal} ${name} ${code}`;
      expect(await cell.ask(), label).toEqual({ ok: false, code: answer });
      expect(cell.fired(), label).toBe(1);
      expect(gate.refused[0], label).toBe(code);
      const nothing = { own: 0, all: 0, twice: false, state: 'pending' };
      expect(await cell.receipts(), label).toEqual(nothing);
      cell.on();
      expect(await cell.ask('replay'), `${label} retry`).toEqual({ ok: false, code: 'conflict' });
      expect(await cell.receipts(), `${label} retry`).toEqual(nothing);
    })
  );
}

/** A reservation outside the inventory, committed before, at the locked check and after the write. */
async function outsideReservation(world: World) {
  const shown = await openCell(world, 'review', 'load');
  await shown.reserveOutside();
  expect(await shown.ask()).toMatchObject({
    ok: true,
    value: { status: 'pending', evidence: { approval: 'unavailable' } },
  });
  const early = (cell: OpenCell) => cell.reserveOutside();
  const during = (before: Boundary) => (cell: OpenCell) => {
    cell.on({ before, run: cell.reserveOutside });
    return Promise.resolve();
  };
  const moments = [
    ['before the decision', early, 'stale'],
    ['at the locked check', during(TARGET), 'stale'],
    ['after the write', during(RECEIPT), 'unknown'],
  ] as const;
  await runSequentially(moments, async ([label, prepare, code]) => {
    const cell = await openCell(world, 'review', 'decide');
    await prepare(cell);
    expect(await cell.ask(), label).toEqual({ ok: false, code });
    expect(cell.fired(), label).toBe(label === 'before the decision' ? 0 : 1);
    expect(await cell.receipts(), label).toMatchObject({ all: 0, state: 'pending' });
  });
}

/** What the exact predicate leaves out in PostgreSQL, and what a replacement shows again. */
async function livePredicate(world: World) {
  const cell = await openCell(world, 'review', 'list');
  await cell.change('own');
  await cell.change('replace');
  const { tenant, actor, role } = cell;
  await timedPhase('readback', () =>
    asPrincipal(world.observer, { tenant, actor, role }, async tx => {
      const [{ exact, weakened }] = await tx`select
      count(*) filter (where revoked_at is null and valid_until > statement_timestamp())::int
        as exact,
      count(*) filter (where revoked_at is null or valid_until > statement_timestamp())::int
        as weakened
      from membership_import_assignments
      where staff_user_id=${actor} and capacity='decision' and source_key='direct'`;
      expect({ exact, weakened }).toEqual({ exact: 1, weakened: 2 });
    })
  );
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
  return timedGroup('helper', 'portalMatrix', () => runPortalMatrix(world));
}

async function runPortalMatrix(world: World) {
  const watch = watchStatements();
  const faults: string[] = [];
  let cells = 0;
  let late = 0;
  try {
    await runSequentially(OPERATIONS, async ([portal, name, operation]) => {
      const run = async (from: MatrixStep[], during: [MatrixStep, MatrixStep?]) => {
        const open = () => openCell(world, portal, name);
        const found = await timedGroup(
          'matrix',
          `generated/${portal}/${name}/${from.join('+') || 'none'}/${during.join('+')}`,
          () => runMatrix(open, operation, { from, during })
        );
        expect(found.cells + found.late.length, `${portal} ${name}`).toBeGreaterThan(5);
        cells += found.cells;
        late += found.late.length;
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
    });
    await timedGroup('probe', 'boundaries', () => boundaries(world));
    const named = await namedPairs((portal, name) => openCell(world, portal, name));
    cells += named.cells;
    late += named.late;
    faults.push(...named.faults);
    await timedGroup('probe', 'operationKeys', () => operationKeys(world));
    await timedGroup('probe', 'refusals', () => refusals(world));
    await timedGroup('probe', 'outsideReservation', () => outsideReservation(world));
    await timedGroup('probe', 'livePredicate', () => livePredicate(world));
  } finally {
    watch.mockRestore();
  }
  process.stdout.write(`recovery matrix on PostgreSQL, cells: ${cells}, late writes: ${late}\n`);
  expect(summary(faults)).toEqual({});
}
