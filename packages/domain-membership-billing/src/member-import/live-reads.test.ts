import type { TenantTransaction } from '@interdomestik/database';
import {
  legalEntities,
  membershipImportAssignments as assignments,
} from '@interdomestik/database/schema';
import { and, eq, gt, isNull, lte, not, or, sql, type SQL } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { REVIEWED } from './live-reads.forms.test-support';
import { FORMS, normal, unlimitedReads } from './live-reads.test-support';
import { reviewCell, staffCell } from './matrix-cells.test-support';
import { resetStore, store, transaction } from './matrix-store.test-support';
import { DIRECT, installPortalEnvironment, tenant } from './portal-unit.test-support';
import type { Scope } from './protocol.server';
import { liveDecisionGrant } from './review-lists.server';

// A read of assignments passes only as the complete text of a reviewed statement of the server.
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
/** The statement of `delegations` with another condition. */
const read = (where: SQL | undefined) => {
  resetStore('delegate');
  return transaction(tx =>
    (tx as TenantTransaction)
      .select({
        id: assignments.id,
        entity: assignments.legalEntityId,
        source: assignments.sourceKey,
        sponsor: assignments.sponsorId,
      })
      .from(assignments)
      .innerJoin(
        legalEntities,
        and(
          eq(legalEntities.tenantId, assignments.tenantId),
          eq(legalEntities.id, assignments.legalEntityId),
          eq(legalEntities.isActive, true)
        )
      )
      .where(where)
      .limit(10_001)
  );
};

describe('a read through the store', () => {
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
    [
      'only the actor of somebody else',
      and(target, and(eq(assignments.staffUserId, 'x'), capacity, revoked, early, late)),
    ],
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
});

type Judged = Readonly<{ form: string; faults: string[] }>;
type Sent = Readonly<{
  text: string;
  params: readonly unknown[];
  /** The normalized statement with its parameters numbered and labelled. */
  form: string;
  judge: (text: string, params: readonly unknown[]) => Judged;
  faults: (text: string) => string[];
}>;
/** Every different assignments read the portals send, also after a revocation when asked. */
async function sentReads(revoked: boolean) {
  const sent = new Map<string, Sent>();
  const keep = (kind: string) => {
    const { actor } = store;
    const judge: Sent['judge'] = (text, params) => ({
      form: normal(text, params, actor, kind),
      faults: unlimitedReads(text, params, actor, kind),
    });
    for (const [text, params] of store.reads) {
      const { form } = judge(text, params);
      const faults = (other: string) => judge(other, params).faults;
      // The same text with other labels is another statement.
      sent.set(form + text, { text, params, form, judge, faults });
    }
  };
  const ask = async (open: typeof reviewCell, kind: string, name: string) => {
    const cell = await open(name);
    expect(await cell.ask()).toMatchObject({ ok: true });
    keep(kind);
    if (!revoked) return;
    await cell.change('revoke');
    await cell.ask();
    keep(kind);
  };
  const staff = staffCell([DIRECT], [DIRECT]);
  for (const name of ['list', 'preview', 'renew', 'submit', 'outcome'])
    await ask(staff, 'import', name);
  for (const name of ['list', 'load', 'prepare', 'renew', 'decide', 'outcome'])
    await ask(reviewCell, 'decision', name);
  return [...sent.values()];
}

/** What was sent and is no reviewed form, and which reviewed forms nobody sent. */
function compared(forms: readonly string[]) {
  const sent = new Set(forms);
  return {
    unknown: [...sent].filter(form => !FORMS.has(form)),
    unused: [...FORMS].filter(form => !sent.has(form)),
  };
}
/** The history for two targets has 19 parameters; a third target adds three. */
const isShortHistory = ({ text, params }: Sent) =>
  text.includes('"successor"') && params.length === 19;
/** That history as one for three targets: the last target twice, and one space doubled. */
function repeated({ text, params }: Sent): [string, unknown[]] {
  const target = /\("membership_import_lists"\."legal_entity_id" = \$\d+ and [^()]*::text\)/gu;
  const last = [...text.matchAll(target)].at(-1)!;
  const end = last.index + last[0].length;
  const again = last[0].replace('distinct from', 'distinct  from');
  const longer = `${text.slice(0, end)} or ${again}${text.slice(end)}`;
  let index = 0;
  const numbered = longer.replace(/\$\d+/gu, () => {
    index += 1;
    return `$${index}`;
  });
  return [numbered, [...params.slice(0, 15), ...params.slice(12)]];
}

/** An OR on either side at every level between a read and the end of its last own clause. */
function widened(text: string, index: number) {
  const found: string[] = [];
  // A read inside another statement answers for the clause that holds the receipt as well.
  let clauses = text.slice(0, index).endsWith(' in (select "id" from "') ? 2 : 1;
  let left = text.indexOf(' where (', index) + ' where ('.length;
  let right = left;
  const add = (at: number, words: string) => found.push(text.slice(0, at) + words + text.slice(at));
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

describe('a statement of the server', () => {
  let sent: Sent[] = [];
  beforeEach(async () => {
    sent = await sentReads(false);
  });

  it('passes in its reviewed form, and every reviewed form is a statement the server sends', async () => {
    const all = await sentReads(true);
    expect(all.flatMap(({ text, faults }) => faults(text))).toEqual([]);
    expect(compared(all.map(({ form }) => form))).toEqual({ unknown: [], unused: [] });
    expect(FORMS.size).toBe(REVIEWED.length);
  });
  it('finds a reviewed form that nobody sends behind a repeated statement', async () => {
    const all = await sentReads(true);
    const short = all.find(isShortHistory)!;
    const { form, faults } = short.judge(...repeated(short));
    // It passes: another text of a form that was sent already. So counting texts misses the gap.
    expect(faults).toEqual([]);
    const forms = all.map(item => (item === short ? form : item.form));
    expect(forms).toHaveLength(REVIEWED.length);
    expect(compared(forms)).toEqual({ unknown: [], unused: [short.form] });
  });
  it('passes with other white space between its words only', () => {
    for (const { text, faults } of sent) {
      expect(faults(text.replaceAll(' ', '\n\t '))).toEqual([]);
      expect(faults(text.replace(' where ', ' WHERE '))).toHaveLength(1);
      expect(faults(text.replace('(', '( '))).toHaveLength(1);
    }
  });
  it('fails with an OR at every level of every assignment read', () => {
    const wider = sent.flatMap(({ text, faults }) =>
      [...text.matchAll(/(?<=from ")membership_import_assignments/gu)].flatMap(({ index }) =>
        widened(text, index).map(changed => ({ changed, faults }))
      )
    );
    expect([sent.length, wider.length]).toEqual([8, 58]);
    expect(wider.filter(({ changed, faults }) => faults(changed).length === 0)).toEqual([]);
  });

  // The ON clause of `selectItems` with its brackets, and in it the live assignment of the receipt.
  const JOIN = 'from "membership_import_lists" left join "membership_import_receipts" on ';
  const ASSIGNED = '"membership_import_receipts"."assignment_id" in (';
  const SAME = '"membership_import_receipts"."list_id" = "membership_import_lists"."id"';
  const LEFT = 'left("membership_import_lists"."id"::text, 1) = \'x\'';
  const PART = ' and "membership_import_assignments"."revoked_at" is null';
  const TARGET = / and "membership_import_assignments"\."legal_entity_id" = [^)]*\)/u;
  const changed = (change: (on: string, assigned: string) => string) => {
    const { text, faults } = sent.find(item => item.text.includes(JOIN))!;
    const from = text.indexOf(JOIN) + JOIN.length;
    const middle = text.indexOf(ASSIGNED, from);
    const to = text.indexOf(' where ("membership_import_lists"."tenant_id" = ', middle);
    if (Math.min(middle, to) < 0) throw new Error('No ON clause of the receipt');
    const on = change(text.slice(from, to), text.slice(middle, to - 1));
    const result = text.slice(0, from) + on + text.slice(to);
    return { same: result === text, faults: faults(result) };
  };
  it('passes with its own ON clause', () => {
    expect(changed(on => on)).toEqual({ same: true, faults: [] });
  });
  it.each<[string, (on: string, assigned: string) => string]>([
    ['a function named like a join and an OR', on => `${on} AND ${LEFT}\nOR ${SAME}`],
    ['the same inside its bracket', on => `${on.slice(0, -1)} AND ${LEFT}\nOR ${SAME})`],
    ['an AND behind it', on => `${on} and ${SAME}`],
    ['an AND before it', on => `${SAME} and ${on}`],
    ['an OR behind it', on => `${on} or ${SAME}`],
    ['an OR before it', on => `${SAME} or ${on}`],
    ['an OR behind an AND', on => `${on} and ${SAME} or ${SAME}`],
    ['an OR on another line', on => `${on}\nOR ${SAME}`],
    ['an OR without spaces', on => `${on}or(${SAME})`],
    ['a comparison behind it', on => `${on} is not null`],
    ['a negation before it', on => `not ${on}`],
    ['an OR in a nested bracket', on => `(${SAME} and (${on} or ${SAME}))`],
    ['an OR beside the assignment', (on, read) => on.replace(read, `(${read} or true)`)],
    ['an OR two groups above', on => `(${on} and ${SAME}) or true`],
    ['a part missing', on => on.replace(PART, '')],
    ['only the predicate, without the target of the receipt', on => on.replace(TARGET, '')],
    ['a negated assignment', (on, read) => on.replace(read, `not ${read}`)],
    ['a wrapped assignment', (on, read) => on.replace(read, `coalesce(${read}, true)`)],
  ])('fails with %s in its ON clause', (_name, on) => {
    expect(changed(on)).toEqual({ same: false, faults: [expect.any(String)] });
  });
  it('fails with the condition on a join that keeps every receipt', () => {
    const { text, faults } = sent.find(item => item.text.includes(JOIN))!;
    expect(faults(text.replace(' left join ', ' full join '))).toHaveLength(1);
  });
});
