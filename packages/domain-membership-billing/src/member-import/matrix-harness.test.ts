import type { TenantTransaction } from '@interdomestik/database';
import {
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportReceipts as events,
} from '@interdomestik/database/schema';
import { and, eq, gt, inArray, isNull, lte, not, or, sql, type SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { unlimitedReads } from './live-reads.test-support';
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
import { resetStore, store, transaction } from './matrix-store.test-support';
import { DIRECT, installPortalEnvironment, tenant } from './portal-unit.test-support';
import type { Scope } from './protocol.server';
import { runMatrix, type MatrixCell, type Scenario } from './recovery-matrix.test-support';
import { liveDecisionGrant } from './review-lists.server';

// The recovery matrix proves only what its store and its oracle can refuse. These cases show that
// each of them refuses a wrong statement, a wrong commit and a wrong answer.
vi.mock('@interdomestik/database/free-start-drafts', () => ({
  withPrincipalTenantContext: async (
    _authority: unknown,
    work: (tx: unknown) => Promise<unknown>
  ) => (await import('./matrix-store.test-support')).transaction(work),
}));
installPortalEnvironment();

const now = sql`statement_timestamp()`;
const PREDICATE = {
  actor: eq(assignments.staffUserId, 'delegate'),
  capacity: eq(assignments.capacity, 'decision'),
  revoked: isNull(assignments.revokedAt),
  early: lte(assignments.validFrom, now),
  late: gt(assignments.validUntil, now),
};
const without = (missing: string) =>
  and(
    eq(assignments.tenantId, tenant),
    and(...Object.entries(PREDICATE).flatMap(([name, part]) => (name === missing ? [] : [part])))
  );
const run = <T>(work: (tx: TenantTransaction) => Promise<T>) => {
  resetStore('delegate');
  return transaction(tx => work(tx as TenantTransaction));
};
const read = (where: SQL | undefined) =>
  run(tx =>
    tx
      .select({
        id: assignments.id,
        entity: assignments.legalEntityId,
        source: assignments.sourceKey,
        sponsor: assignments.sponsorId,
      })
      .from(assignments)
      .where(where)
  );

describe('the store', () => {
  it('answers a read with the whole live predicate from the live assignments', async () => {
    const rows = await read(without('nothing'));
    expect(rows.map(({ id }) => id)).toEqual(['grant-0', 'grant-1', 'grant-2']);
    expect(store.faults).toEqual([]);
  });

  const refused = [
    expect.stringContaining('reads assignments without the exact live predicate | '),
  ];
  it.each(Object.keys(PREDICATE))('shows other assignments to a read without %s', async part => {
    const rows = await read(without(part));
    expect(rows.some(({ id }) => id.startsWith('grant-old'))).toBe(true);
    expect(store.faults).toEqual(refused);
  });

  const { actor, capacity, revoked, early, late } = PREDICATE;
  const live = and(actor, capacity, revoked, early, late)!;
  const target = eq(assignments.tenantId, tenant);
  const DISGUISED: [string, SQL | undefined][] = [
    ['an OR between two parts', and(target, and(actor, capacity, or(revoked, late), early))],
    ['an OR beside the predicate', or(and(target, live), sql`true`)],
    [
      'an OR around one part',
      and(target, and(actor, capacity, or(revoked, sql`true`), early, late)),
    ],
    ['parts in another order', and(target, and(capacity, actor, revoked, early, late))],
    ['the dates in another order', and(target, and(actor, capacity, late, early, revoked))],
    ['a negated predicate', and(target, not(live))],
    ['one negated part', and(target, and(actor, capacity, not(revoked), early, late))],
    ['a wrapped predicate', and(target, sql`coalesce(${live}, true)`)],
    ['a predicate in a CASE', and(target, sql`case when ${live} then true else true end`)],
    ['the actor of somebody else', and(target, and(eq(assignments.staffUserId, 'x'), live))],
    ['the predicate twice', and(target, live, live)],
    ['no predicate', undefined],
  ];
  it.each(DISGUISED)('refuses %s', async (_name, where) => {
    const rows = await read(where);
    expect(rows.some(({ id }) => id.startsWith('grant-old'))).toBe(true);
    expect(store.faults).toEqual(refused);
  });

  const scoped = { tenant, actor: 'delegate' } as Scope;
  it('knows the predicate of the live decision helper', async () => {
    await read(and(target, liveDecisionGrant(scoped)));
    expect(store.faults).toEqual([]);
  });

  const receipt = and(
    live,
    eq(assignments.legalEntityId, lists.legalEntityId),
    or(eq(assignments.sourceKey, lists.sourceKey), eq(assignments.sponsorId, lists.sponsorId))
  );
  const nested = (
    where: SQL | undefined,
    wrap = (read: SQL) => and(eq(events.operation, 'decide'), read)
  ) =>
    run(tx =>
      tx
        .select({ id: events.id })
        .from(events)
        .innerJoin(lists, eq(lists.id, events.listId))
        .where(
          wrap(
            inArray(
              events.assignmentId,
              tx.select({ id: assignments.id }).from(assignments).where(where)
            )
          )
        )
    );
  it('accepts the live assignment of a receipt inside another statement', async () => {
    await nested(and(target, receipt));
    expect(store.faults.filter(fault => fault.startsWith('reads'))).toEqual([]);
  });
  it.each<[string, SQL | undefined, ((read: SQL) => SQL | undefined)?]>([
    ['a part missing', without('revoked')],
    ['only the predicate, without the target of the receipt', and(target, live)],
    ['an OR beside it', and(target, receipt), read => or(read, sql`true`)],
    ['an OR two groups above', and(target, receipt), read => or(and(target, read), sql`true`)],
    ['a negation', and(target, receipt), read => not(read)],
    ['a wrapper', and(target, receipt), read => sql`coalesce(${read}, true)`],
  ])('refuses the same read inside another statement with %s', async (_name, where, wrap) => {
    await nested(where, wrap);
    expect(store.faults.filter(fault => fault.startsWith('reads'))).toEqual(refused);
  });

  // The condition of the receipt in the ON clause of `selectItems`, with more behind or before it.
  const mine = (tx: TenantTransaction) =>
    and(
      eq(events.operation, 'decide'),
      inArray(
        events.assignmentId,
        tx.select({ id: assignments.id }).from(assignments).where(and(target, receipt))
      )
    )!;
  const same = eq(events.listId, lists.id);
  it.each<[string, boolean, (on: SQL) => SQL]>([
    ['nothing else', true, on => on],
    ['an AND behind it', true, on => sql`${on} and ${same}`],
    ['an AND before it', true, on => sql`${same} and ${on}`],
    ['an OR behind it', false, on => sql`${on} or ${same}`],
    ['an OR before it', false, on => sql`${same} or ${on}`],
    ['an OR behind an AND', false, on => sql`${on} and ${same} or ${same}`],
    ['an OR on another line', false, on => sql`${on}\nOR ${same}`],
    ['an OR without spaces', false, on => sql`${on}or(${same})`],
    ['a comparison behind it', false, on => sql`${on} is not null`],
    ['a negation before it', false, on => sql`not ${on}`],
    ['an OR in a nested bracket', false, on => sql`(${same} and (${on} or ${same}))`],
  ])('judges a whole ON clause with %s', async (_name, passes, on) => {
    await run(tx =>
      tx
        .select({ id: lists.id })
        .from(lists)
        .leftJoin(events, on(mine(tx)))
    );
    expect(store.faults.filter(fault => fault.startsWith('reads'))).toEqual(passes ? [] : refused);
  });
  it('refuses the condition on a join that keeps every receipt', async () => {
    await run(tx => tx.select({ id: events.id }).from(events).leftJoin(lists, mine(tx)));
    expect(store.faults.filter(fault => fault.startsWith('reads'))).toEqual(refused);
  });

  /** An OR on either side at every level between a read and the end of its last own clause. */
  function widened(text: string, index: number) {
    const found: string[] = [];
    // A read inside another statement answers for the clause that holds the receipt as well.
    let clauses = text.slice(0, index).endsWith(' in (select "id" from "') ? 2 : 1;
    let left = text.indexOf(' where (', index) + ' where ('.length;
    let right = left;
    const add = (at: number, words: string) =>
      found.push(text.slice(0, at) + words + text.slice(at));
    while (clauses > 0) {
      // One bracket further out on both sides.
      for (let depth = 1; depth > 0; left -= 1)
        depth += Number(text[left - 1] === ')') - Number(text[left - 1] === '(');
      for (let depth = 1; depth > 0; right += 1)
        depth += Number(text[right] === '(') - Number(text[right] === ')');
      if (left < 0 || right > text.length) throw new Error('No clause around the read');
      if (!text.startsWith('(select', left)) add(left + 1, 'true or ');
      add(right - 1, ' or true');
      if (/ (?:on|where) $/u.test(text.slice(0, left))) {
        add(left, 'true or ');
        add(right, ' or true');
        clauses -= 1;
      }
    }
    return found;
  }
  it('refuses an OR at every level of every assignment read of the server', async () => {
    const sent = new Map<string, readonly [readonly unknown[], string, string]>();
    for (const [open, kind, names] of [
      [staffCell([DIRECT], [DIRECT]), 'import', ['list', 'preview', 'renew', 'submit', 'outcome']],
      [reviewCell, 'decision', ['list', 'load', 'prepare', 'renew', 'decide', 'outcome']],
    ] as const)
      for (const name of names) {
        const cell = await open(name);
        expect(await cell.ask()).toMatchObject({ ok: true });
        for (const [text, params] of store.reads) sent.set(text, [params, store.actor, kind]);
      }
    const accepted: string[] = [];
    let tried = 0;
    for (const [text, [params, actor, kind]] of sent) {
      expect(unlimitedReads(text, params, actor, kind)).toEqual([]);
      for (const { index } of text.matchAll(/(?<=from ")membership_import_assignments/gu))
        for (const wider of widened(text, index)) {
          tried += 1;
          if (unlimitedReads(wider, params, actor, kind).length === 0) accepted.push(wider);
        }
    }
    process.stdout.write(`reads ${sent.size}, widened ${tried}, accepted ${accepted.length}\n`);
    expect(accepted).toEqual([]);
  });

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
      ask: async () => {
        fired = marks;
        return marks ? { ok: true, value: wrong } : right;
      },
      change: async () => {},
      schedule: next => {
        marks = next.filter(([statement]) => statement === 1).length;
      },
      fired: () => fired,
      late: () => 0,
      receipts: async () => committed,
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
