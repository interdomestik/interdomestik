import type { TenantTransaction } from '@interdomestik/database';
import {
  membershipImportAssignments as assignments,
  membershipImportLists as lists,
} from '@interdomestik/database/schema';
import { and, eq, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';
import { reviewCell } from './matrix-cells.test-support';
import { resetStore, store, transaction } from './matrix-store.test-support';
import { installPortalEnvironment, tenant } from './portal-unit.test-support';
import { runMatrix, type MatrixCell } from './recovery-matrix.test-support';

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
    ...Object.entries(PREDICATE).flatMap(([name, part]) => (name === missing ? [] : [part]))
  );
const run = <T>(work: (tx: TenantTransaction) => Promise<T>) => {
  resetStore('delegate');
  return transaction(tx => work(tx as TenantTransaction));
};
const read = (missing: string) =>
  run(tx =>
    tx
      .select({
        id: assignments.id,
        entity: assignments.legalEntityId,
        source: assignments.sourceKey,
        sponsor: assignments.sponsorId,
      })
      .from(assignments)
      .where(without(missing))
  );

describe('the store', () => {
  it('answers a read with the whole live predicate from the live assignments', async () => {
    const rows = await read('nothing');
    expect(rows.map(({ id }) => id)).toEqual(['grant-0', 'grant-1', 'grant-2']);
    expect(store.faults).toEqual([]);
  });

  it.each(Object.keys(PREDICATE))('shows other assignments to a read without %s', async part => {
    const rows = await read(part);
    expect(rows.some(({ id }) => id.startsWith('grant-old'))).toBe(true);
    expect(store.faults).toEqual([expect.stringContaining(`reads assignments without ${part} | `)]);
  });

  it('refuses the same read inside another statement', async () => {
    const nested = (missing: string) =>
      run(tx =>
        tx
          .select({ digest: lists.digest })
          .from(lists)
          .where(
            inArray(
              lists.sourceKey,
              tx.select({ id: assignments.sourceKey }).from(assignments).where(without(missing))
            )
          )
      );
    await nested('nothing');
    expect(store.faults).toEqual([]);
    await nested('revoked');
    expect(store.faults).toEqual([expect.stringContaining('without revoked')]);
  });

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
