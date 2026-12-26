import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';

import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { register } from './privacy-register.fixture';
import { ownEntryElsewhere, sharedPrefix } from './privacy-rights-shared.fixture';
import { procedureBlock, subject, tenant } from './privacy-rights.fixture';
import type { Person } from './privacy-rights-persons.fixture';

type Tx = postgres.TransactionSql;
type Leftover = Readonly<{ table_name: string; column_name: string }>;

const undo = new Error('Undo this rehearsal');

export const request = {
  REQUEST_ID: 'synthetic-request-1',
  TENANT_ID: tenant,
  USER_ID: subject.user,
  EMAIL: subject.email,
  CASE_IDS: '',
};
export type RequestValues = Partial<typeof request>;

/** The document opens its own transaction; here the test's transaction takes its place. */
export const open = (values: RequestValues = {}) =>
  procedureBlock('open', { ...request, ...values }).replace(/^begin;\n/u, '');

export async function erase(
  tx: Tx,
  cases: string,
  values: RequestValues = {},
  changed = (sql: string) => sql
) {
  await tx.unsafe(open({ ...values, CASE_IDS: cases }));
  await tx.unsafe(procedureBlock('stop'));
  await tx.unsafe(changed(procedureBlock('erase-account')));
  await tx.unsafe(procedureBlock('erase-cases'));
  await tx.unsafe(procedureBlock('record'));
}

export async function search(tx: Tx) {
  await tx.unsafe(procedureBlock('search'));
  const rows = await tx<Leftover[]>`select table_name, column_name from privacy_leftover
    order by table_name collate "C", column_name collate "C"`;
  return rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`);
}

export async function undone(admin: postgres.Sql, work: (tx: Tx) => Promise<void>) {
  await assert.rejects(
    admin.begin(async tx => {
      await work(tx);
      throw undo;
    }),
    error => error === undo
  );
}

type StoredRow = Readonly<Record<string, unknown>>;
export type StoredRows = Record<string, StoredRow[]>;

/** Every row of the public tables whose content names this person or one of the person's ids. */
export async function rowsNaming(admin: postgres.Sql | postgres.TransactionSql, person: Person) {
  const tables = await admin<{ name: string }[]>`select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`;
  const found: StoredRows = {};
  await runSequentially([...tables], async ({ name }) => {
    const rows = await admin<{ row: StoredRow }[]>`select to_jsonb(t) as row from ${admin(name)} t
      where strpos(to_jsonb(t)::text, ${person.user}) > 0 or strpos(to_jsonb(t)::text, ${person.case}) > 0
        or strpos(to_jsonb(t)::text, ${person.name}) > 0 or strpos(to_jsonb(t)::text, ${'"' + person.email + '"'}) > 0
        or strpos(to_jsonb(t)::text, ${'-otp-' + person.email}) > 0
        or strpos(to_jsonb(t)::text, ${person.phone}) > 0
      order by to_jsonb(t)::text`;
    if (rows.length > 0) found[name] = rows.map(({ row }) => row);
  });
  return found;
}

/** The rows that a filter keeps; a table without one of them is left out. */
function only(rows: StoredRows, keep: (row: StoredRow) => boolean): StoredRows {
  return Object.fromEntries(
    Object.entries(rows)
      .map(([table, all]) => [table, all.filter(row => keep(row))] as const)
      .filter(([, kept]) => kept.length > 0)
  );
}
const isShared = (row: StoredRow) => String(row.id).startsWith(sharedPrefix);
export const ownRows = (rows: StoredRows) => only(rows, row => !isShared(row));
export const sharedOnly = (rows: StoredRows) => only(rows, isShared);
/** What must stay as it is: everything of this person except the subject's own entry. */
export const untouched = (rows: StoredRows) => only(rows, row => row.id !== ownEntryElsewhere);

const erasedValue = (before: unknown, after: unknown) =>
  after === null || after === false
    ? before !== after
    : before !== after && /erased|\[destroyed\]/u.test(JSON.stringify(after));

/**
 * Compares every column on its own with the list of the register, in both directions: a column that
 * keeps its value, one that no row of the seed fills, and one that changes without being listed.
 */
export function forgottenColumns(before: StoredRows, after: StoredRows): string[] {
  const key = (row: StoredRow) => row.id ?? row.claim_id;
  return Object.entries(before).flatMap(([table, rows]) => {
    const { erasure, erased } = register[table];
    if (erasure !== 'anonymise') return [];
    const later = new Map((after[table] ?? []).map(row => [key(row), row]));
    const listed = erased.flatMap(column => {
      if (/(?:_at|At)$/u.test(column)) {
        const set = [...later.values()].some(row => row[column] !== null);
        return set ? [] : [`${table}.${column}: not set`];
      }
      const filled = rows.filter(row => row[column] !== null && row[column] !== undefined);
      if (filled.length === 0) return [`${table}.${column}: no row fills it`];
      const kept = filled.some(row => !erasedValue(row[column], later.get(key(row))?.[column]));
      return kept ? [`${table}.${column}: not erased`] : [];
    });
    const others = Object.keys(rows[0]).filter(
      column =>
        !erased.includes(column) &&
        rows.some(row => !isDeepStrictEqual(row[column], later.get(key(row))?.[column]))
    );
    return [...listed, ...others.map(column => `${table}.${column}: changed, but not listed`)];
  });
}
