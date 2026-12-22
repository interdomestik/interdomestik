import type { TenantTransaction } from '@interdomestik/database';
import {
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
  membershipImportReceipts as events,
} from '@interdomestik/database/schema';
import { and, eq, gt, inArray, isNull, lte, not, or, sql, type SQL } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { reviewCell, staffCell } from './matrix-cells.test-support';
import { resetStore, store, transaction } from './matrix-store.test-support';
import { DIRECT, installPortalEnvironment, tenant } from './portal-unit.test-support';
import type { Scope } from './protocol.server';
import { runMatrix, type MatrixCell } from './recovery-matrix.test-support';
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

  // The new upload carries its own key after the replacement, so nothing makes it wait.
  it('lets a write with another operation key commit at its own boundary', async () => {
    const cell = await staffCell([DIRECT], [DIRECT])('submit');
    cell.schedule([
      [14, 'replace'],
      [26, 'own'],
    ]);
    const answer = await cell.ask();
    expect(cell.fired()).toBe(2);
    expect(store.waited).toBe(0);
    expect(answer).toMatchObject({ ok: true, value: { status: 'existing_upload' } });
    expect(await cell.receipts()).toMatchObject({ own: 1, all: 1, twice: false });
  });
  it('makes a write with the same operation key wait', async () => {
    const cell = await staffCell([DIRECT], [DIRECT])('submit');
    cell.schedule([[26, 'own']]);
    const answer = await cell.ask();
    expect(cell.fired()).toBe(1);
    expect(store.waited).toBe(1);
    expect(answer).toMatchObject({ ok: true, value: { status: 'recorded' } });
    expect(await cell.receipts()).toMatchObject({ own: 1, all: 1, twice: false });
  });

  it.each([
    ['submit', 29, '42501', 'conflict'],
    ['submit', 39, '23514', 'conflict'],
    ['decide', 36, '42501', 'unknown'],
    ['decide', 46, '23514', 'unknown'],
  ] as const)(
    'refuses a %s whose assignment is replaced before statement %i with %s',
    async (name, statement, refused, code) => {
      const open = name === 'submit' ? staffCell([DIRECT], [DIRECT]) : reviewCell;
      const cell = await open(name);
      cell.schedule([[statement, 'replace']]);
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

  it('accepts an empty answer during a revocation', async () => {
    const { faults } = await reading({ assigned: true, pending: [], history: [] });
    expect(faults).toEqual([]);
  });
});
