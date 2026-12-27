import { describe, expect, it, vi } from 'vitest';
import {
  CHECK,
  LOCK,
  RECEIPT,
  TARGET,
  UPLOAD,
  type Boundary,
  type Mark,
} from './matrix-boundaries.test-support';
import { reviewCell, staffCell } from './matrix-cells.test-support';
import { store } from './matrix-store.test-support';
import { DIRECT, installPortalEnvironment } from './portal-unit.test-support';
import {
  runMatrix,
  type MatrixCell,
  type Scenario,
} from './__tests__/recovery-matrix.test-support';

// The recovery matrix proves only what its store and its oracle can refuse. These cases show that
// each of them refuses a wrong commit and a wrong answer; `live-reads.test.ts` does it for a statement.
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: async (
    _authority: unknown,
    work: (tx: unknown) => Promise<unknown>
  ) => (await import('./matrix-store.test-support')).transaction(work),
}));
installPortalEnvironment();

describe('the store', () => {
  // The new upload carries its own key after the replacement, so nothing makes it wait.
  it('lets a write with another operation key commit at its own boundary', async () => {
    const cell = await staffCell([DIRECT], [DIRECT])('submit');
    cell.schedule([
      [LOCK, 'replace'],
      [UPLOAD, 'own'],
    ]);
    const answer = await cell.ask();
    expect(cell.fired()).toBe(2);
    expect(store.waited).toBe(0);
    expect(answer).toMatchObject({ ok: true, value: { status: 'existing_upload' } });
    expect(await cell.receipts()).toMatchObject({ own: 1, all: 1, twice: false });
  });
  it('makes a write with the same operation key wait', async () => {
    const cell = await staffCell([DIRECT], [DIRECT])('submit');
    cell.schedule([[UPLOAD, 'own']]);
    const answer = await cell.ask();
    expect(cell.fired()).toBe(1);
    expect(store.waited).toBe(1);
    expect(answer).toMatchObject({ ok: true, value: { status: 'recorded' } });
    expect(await cell.receipts()).toMatchObject({ own: 1, all: 1, twice: false });
  });

  it.each([
    ['submit', 'receipt', '42501', 'conflict'],
    ['submit', 'check', '23514', 'conflict'],
    ['decide', 'receipt', '42501', 'unknown'],
    ['decide', 'check', '23514', 'unknown'],
  ] as const)(
    'refuses a %s whose assignment is replaced before its %s with %s',
    async (name, boundary, refused, code) => {
      const open = name === 'submit' ? staffCell([DIRECT], [DIRECT]) : reviewCell;
      const cell = await open(name);
      cell.schedule([[boundary === 'check' ? CHECK : RECEIPT, 'replace']]);
      expect(await cell.ask()).toEqual({ ok: false, code });
      expect(cell.fired()).toBe(1);
      expect(store.refused).toEqual([refused]);
      expect(await cell.receipts()).toMatchObject({ all: 0, state: 'pending' });
      cell.schedule([]);
      expect(await cell.ask()).toEqual({ ok: false, code: 'conflict' });
    }
  );

  it('rolls a decision back when its receipt is hidden before the deferred check', async () => {
    const first = await reviewCell('decide');
    // Counts the statements of the decision without those that prepared it.
    first.schedule([]);
    expect(await first.ask()).toMatchObject({ ok: true });
    // The check is the last statement of a decision that succeeds.
    const last = store.statements;
    const cell = await reviewCell('decide');
    cell.schedule([[last, 'replace']]);
    expect(await cell.ask()).toEqual({ ok: false, code: 'unknown' });
    expect(cell.fired()).toBe(1);
    expect(await cell.receipts()).toMatchObject({ all: 0, state: 'pending' });
    cell.schedule([]);
    expect(await cell.ask()).toEqual({ ok: false, code: 'conflict' });
  });
});

describe('the oracle', () => {
  const nothing = { own: 0, all: 0, twice: false, state: 'pending' };
  const approved = { own: 0, all: 1, twice: false, state: 'approved' };
  /** A read whose answer changes to `wrong` only while the assignment is being revoked. */
  const reading = (wrong: object, committed = nothing) => {
    let marks = 0;
    let fired = 0;
    const right = { ok: false, code: 'forbidden' };
    const cell: MatrixCell = {
      ask: () => {
        fired = marks;
        return Promise.resolve(marks ? { ok: true, value: wrong } : right);
      },
      change: () => Promise.resolve(),
      schedule: next => {
        marks = next.filter(([statement]) => statement === 1).length;
      },
      fired: () => fired,
      late: () => 0,
      receipts: () => Promise.resolve(committed),
      faults: () => [],
    };
    const operation = { keyed: false, writes: false };
    return runMatrix(async () => cell, operation, { from: [], during: ['revoke'] });
  };

  it.each([
    ['a state the target never had', { current: 'approved' }, nothing],
    ['a pending target reads as decided', { pending: [], history: [{}] }, nothing],
    ['a pending target reads as decided', { status: 'decided' }, nothing],
    ['a decided target reads as pending', { pending: [{}], history: [] }, approved],
    ['a decided target reads as pending', { status: 'ready' }, approved],
    ['recorded content reads as eligible', { status: 'eligible' }, approved],
    ['no receipt behind it', { status: 'recorded' }, nothing],
    ['no receipt behind it', { own: { reason: null } }, approved],
  ])('refuses during a revocation: %s', async (kind, wrong, committed) => {
    const { faults, cells } = await reading(wrong, committed);
    expect(cells).toBe(1);
    expect(faults).toEqual([expect.stringContaining(`${kind} | `)]);
  });

  const command = { keyed: true, writes: true };
  const decision = (during: Scenario['during'], pairs: Scenario['pairs']) =>
    runMatrix(() => reviewCell('decide'), command, { from: [], during, pairs });
  const overlapping = (who: 'own' | 'peer', first: Boundary, second: Boundary) =>
    who === 'peer'
      ? decision(['peer', 'replace'], [[first, second]])
      : runMatrix(() => staffCell([DIRECT], [DIRECT])('submit'), command, {
          from: [],
          during: ['own', 'replace'],
          pairs: [[first, second]],
        });
  it('meets a named boundary at its own statement after the first change moved the others', async () => {
    const after = async (marks: readonly Mark[]) => {
      const cell = await reviewCell('decide');
      cell.schedule(marks);
      await cell.ask();
      return store.follow.reached;
    };
    // Alone the list is locked at statement 23. After a commit at 18 the check is there instead.
    expect(await after([[23, 'replace']])).toEqual([expect.stringMatching(TARGET.text)]);
    expect(
      (
        await after([
          [18, 'own'],
          [23, 'replace'],
        ])
      )[1]
    ).toMatch(CHECK.text);
    expect(
      await after([
        [LOCK, 'own'],
        [TARGET, 'replace'],
      ])
    ).toHaveLength(1);
    expect(
      (
        await after([
          [LOCK, 'own'],
          [CHECK, 'replace'],
        ])
      )[1]
    ).toMatch(CHECK.text);
  });
  it.each([
    ['waits for the lock of the same key', 'own', UPLOAD, CHECK],
    ['waits for the locked list', 'peer', RECEIPT, CHECK],
  ] as const)('does not credit a commit that %s', async (_name, who, first, second) => {
    const { cells, late, faults } = await overlapping(who, first, second);
    expect({ cells, late, faults }).toEqual({
      cells: 0,
      late: [`${first.name}/${second.name}`],
      faults: [],
    });
  });
  it('refuses a case whose earlier commit had no effect', async () => {
    const twice = runMatrix(() => reviewCell('decide'), command, {
      from: ['peer', 'own'],
      during: ['replace'],
    });
    await expect(twice).rejects.toThrow('own was not committed');
  });
  it('does not credit a pair that ended before its second change', async () => {
    const { cells, early, faults } = await decision(['own', 'replace'], [[18, 46]]);
    expect({ cells, early, faults }).toEqual({ cells: 0, early: ['18/46'], faults: [] });
  });

  it('accepts an empty answer during a revocation', async () => {
    const { faults } = await reading({ assigned: true, pending: [], history: [] });
    expect(faults).toEqual([]);
  });
});
