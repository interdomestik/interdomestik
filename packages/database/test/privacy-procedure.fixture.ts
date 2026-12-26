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

/** The document opens and ends its own transaction; here the test's transaction takes its place. */
const inside = (sql: string) => sql.replaceAll(/^(?:begin|commit|rollback);\n/gmu, '');

/** Block 1 refuses a session without this; the rehearsal holds synthetic persons only. `null`
 * leaves it unset. */
export const open = (values: RequestValues = {}, syntheticOnly: string | null = 'yes') =>
  (syntheticOnly === null ? '' : `set local privacy.synthetic_only = '${syntheticOnly}';\n`) +
  inside(
    procedureBlock(
      'open',
      Object.entries({ ...request, ...values }).map(
        ([key, value]) => `${key.toLowerCase()}=${value}`
      )
    )
  );

export const run = <T extends object>(tx: Tx, block: string, lines: readonly string[] = []) =>
  tx.unsafe<T[]>(inside(procedureBlock(block, lines)));

/** Blocks 5 to 7. */
export const eraseRows = (tx: Tx, changed = (sql: string) => sql) =>
  runSequentially(['erase-account', 'erase-cases', 'record'], async block => {
    await tx.unsafe(changed(procedureBlock(block)));
  });

export async function erase(
  tx: Tx,
  cases: string,
  values: RequestValues = {},
  changed = (sql: string) => sql
) {
  await tx.unsafe(open({ ...values, CASE_IDS: cases }));
  await run(tx, 'stop');
  await eraseRows(tx, changed);
}

export async function filesToDelete(tx: Tx) {
  await run(tx, 'path-holders');
  await run(tx, 'files-to-delete');
  const files = await tx<{ path: string }[]>`select path from privacy_delete_file order by path`;
  return files.map(({ path }) => path);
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
export async function rowsNaming(
  admin: postgres.Sql | postgres.TransactionSql,
  person: Person,
  only?: string
) {
  const tables = await admin<{ name: string }[]>`select c.relname as name from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
      and c.relname = coalesce(${only ?? null}::text, c.relname) order by 1`;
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

/** The file that proves a payment is kept, so its row carries no time of deletion. */
const keepsFile = (row: StoredRow) => row.entity_type === 'payment_attempt';

function problem(column: string, before: StoredRow, after: StoredRow | undefined): string {
  if (/(?:_at|At)$/u.test(column)) {
    const set = after !== undefined && after[column] !== null && after[column] !== before[column];
    if (keepsFile(before)) return set ? 'set for a kept file' : '';
    return set ? '' : 'not set';
  }
  if (before[column] === null || before[column] === undefined) return 'a row does not fill it';
  return erasedValue(before[column], after?.[column]) ? '' : 'not erased';
}

/**
 * Compares every row and every column on its own with the list of the register, in both directions:
 * a value that stays, a row of the seed that does not fill a column, and a change that is not listed.
 */
export function forgottenColumns(before: StoredRows, after: StoredRows): string[] {
  const key = (row: StoredRow) => row.id ?? row.claim_id;
  return Object.entries(before).flatMap(([table, rows]) => {
    const { erasure, erased } = register[table];
    if (erasure !== 'anonymise') return [];
    const later = new Map((after[table] ?? []).map(row => [key(row), row]));
    const found = rows.flatMap(row => {
      const now = later.get(key(row));
      const others = Object.keys(row).filter(
        column => !erased.includes(column) && !isDeepStrictEqual(row[column], now?.[column])
      );
      return [
        ...erased
          .map(column => [column, problem(column, row, now)])
          .filter(([, what]) => what !== '')
          .map(([column, what]) => `${table}.${column}: ${what}`),
        ...others.map(column => `${table}.${column}: changed, but not listed`),
      ];
    });
    return [...new Set(found)];
  });
}
