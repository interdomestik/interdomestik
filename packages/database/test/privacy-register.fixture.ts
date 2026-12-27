// A pattern check finds the written form only; it proves nothing about other forms.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { procedureBlock } from './privacy-rights.fixture';

export const root = fileURLToPath(new URL('../../../', import.meta.url));
export const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

export type Entry = Readonly<{
  class: string;
  holds: 'member' | 'staff' | 'company' | 'none';
  erasure: 'delete' | 'anonymise' | 'by trigger' | 'keep' | 'none';
  /** `yes`, or the reason why the export leaves the table out. */
  exported: string;
  personColumns: readonly string[];
  /** Text columns of a member's table that the procedure leaves as they are. */
  keptText: readonly string[];
  /** The columns that the statements empty, replace or stamp in a row that stays. */
  erased: readonly string[];
  reason: string;
}>;
const unquoted = (cell: string) => cell.replaceAll('`', '');

const names = (cell: string) => (cell === '–' ? [] : unquoted(cell).split(', '));

/** pattern check: the table lines under a '## title' heading of the register page. */
function registerRows(title: string): string[][] {
  const page = read('docs/runbooks/privacy-personal-data-register.md');
  const section = page.split(`\n## ${title}\n`)[1]?.split('\n## ')[0] ?? '';
  return section
    .split('\n')
    .filter(line => line.startsWith('| `'))
    .map(line =>
      line
        .slice(1, -1)
        .split('|')
        .map(cell => cell.trim())
    );
}

export const buckets = registerRows('Buckets').map(([name, family]) => ({
  name: unquoted(name),
  family,
}));
const erasedLists = new Map(
  registerRows('Columns that are erased').map(([name, columns]) => [unquoted(name), names(columns)])
);
export const register: Record<string, Entry> = Object.fromEntries(
  registerRows('Tables').map(([name, group, holds, erasure, exported, columns, text, reason]) => [
    unquoted(name),
    {
      class: group,
      holds: holds as Entry['holds'],
      erasure: erasure as Entry['erasure'],
      exported,
      personColumns: names(columns),
      keptText: names(text),
      erased: erasedLists.get(unquoted(name)) ?? [],
      reason: reason === '–' ? '' : reason,
    },
  ])
);

export type Table = Readonly<{
  name: string;
  columns: Readonly<Record<string, { type?: string }>>;
  checkConstraints?: Readonly<Record<string, { value: string }>>;
  foreignKeys: Readonly<Record<string, { tableTo: string; columnsFrom: readonly string[] }>>;
}>;

const personIdWords = new Set([
  'user',
  'member',
  'recipient',
  'owner',
  'actor',
  'agent',
  'staff',
  'recorder',
  'reviewer',
  'decider',
  'verifier',
  'collector',
  'issuer',
  'receiver',
  'subject',
  'sender',
  'author',
  'uploader',
  'converter',
  'grantor',
  'grantee',
  'referrer',
  'referred',
  'operator',
  'buyer',
  'customer',
]);
const personFactWords = new Set([
  'name',
  'hmac',
  'phone',
  'mobile',
  'address',
  'contact',
  'image',
  'iban',
  'password',
  'ip',
  'ipaddress',
  'useragent',
  'endpoint',
]);
const personRecordNames = new Set([
  'claim',
  'lead',
  'subscription',
  'document',
  'roster_entry',
  'import_row',
  'row',
  'case',
  'handoff',
  'payment',
  'sale',
  'account',
  'session',
  'registration',
  'handover_intent',
  'intent',
  'entity',
  'token',
  'period',
]);

// Match the ASCII words with the same Unicode case folding as the /iu patterns.
const foldName = (name: string) => name.toLowerCase().replaceAll('\u017F', 's');
const lastWord = (name: string) => name.slice(name.lastIndexOf('_') + 1);

function idStem(name: string): string {
  const ending = /_?id$/iu.exec(name);
  return ending ? foldName(name.slice(0, ending.index)) : '';
}

function personId(name: string): boolean {
  // An optional _user ending is already covered by the final word user.
  return personIdWords.has(lastWord(idStem(name)));
}

const personAct = /_by(?:_id|_user_id|_staff_id|_member_id)?$/iu;

function personFact(name: string): boolean {
  return (
    personFactWords.has(foldName(lastWord(name))) ||
    /(?:^|_)(?:birth\w*|user_agent|mailbox_commitment|qr_code_token)$/iu.test(name) ||
    /email/iu.test(name)
  );
}

function personRecord(name: string): boolean {
  return personRecordNames.has(idStem(name));
}

/** pattern check: user foreign keys and the four name patterns above, but tenant_id columns. */
export function personColumns(table: Table): string[] {
  const references = new Set(
    Object.values(table.foreignKeys)
      .filter(key => key.tableTo === 'user')
      .flatMap(key => key.columnsFrom)
  );
  return Object.keys(table.columns).filter(
    column =>
      !/(?:^|_)tenant_id$/u.test(column) &&
      (references.has(column) ||
        personId(column) ||
        personAct.test(column) ||
        personFact(column) ||
        personRecord(column))
  );
}

const internalTextSuffixes = new Set([
  'key',
  'hash',
  'sha256',
  'version',
  'versions',
  'code',
  'ref',
  'token',
  'currency',
  'path',
  'bucket',
]);
const internalTextNames = new Set(['bucket', 'currency', 'currency_code', 'locale']);

function internalText(name: string): boolean {
  return (
    /(?:^|_)id$|Id$/u.test(name) ||
    (name.includes('_') && internalTextSuffixes.has(lastWord(name))) ||
    internalTextNames.has(name)
  );
}

/** pattern check: text, varchar and json types, but foreign keys, internalText names and value checks. */
export function freeText(table: Table): string[] {
  const keys = new Set(Object.values(table.foreignKeys).flatMap(key => key.columnsFrom));
  const checks = Object.values(table.checkConstraints ?? {}).map(({ value }) => value);
  return Object.entries(table.columns)
    .filter(([name, { type = '' }]) => {
      const fixed = [`"${name}" in (`, `"${name}" = '`];
      return (
        /^(?:text|varchar|character varying|json)/u.test(type) &&
        !keys.has(name) &&
        !internalText(name) &&
        !checks.some(check => fixed.some(form => check.includes(form)))
      );
    })
    .map(([name]) => name);
}

/** The text of the statements that erase. */
export const erasure = () =>
  ['erase-account', 'erase-cases', 'record'].map(name => procedureBlock(name)).join(';');

/** pattern check: ', column = ' in the set list of 'update public.table t' statements. */
export function erasedColumns(table: string, sql = erasure()): Set<string> {
  const updates = [`update public.${table} t set `, `update public."${table}" t set `];
  return new Set(
    sql
      .split(';')
      .map(statement => statement.trim().replaceAll(/\s+/gu, ' '))
      .filter(statement => updates.some(start => statement.startsWith(start)))
      .flatMap(statement => [
        ...` , ${statement.split(' set ')[1]?.split(/ (?:from|where) /u)[0] ?? ''}`.matchAll(
          /, "?(\w+)"? = /gu
        ),
      ])
      .map(match => match[1])
  );
}

export function newestSchema(): Table[] {
  const meta = 'packages/database/drizzle/meta';
  const newest =
    readdirSync(path.join(root, meta))
      .filter(name => name.endsWith('_snapshot.json'))
      .sort()
      .at(-1) ?? '';
  const snapshot: { tables: Record<string, Table> } = JSON.parse(read(`${meta}/${newest}`));
  return Object.values(snapshot.tables);
}

/** pattern check: freeText and personFact names without personId or personRecord, but kept text. */
export function mustBeErased(table: Table): string[] {
  const { keptText } = register[table.name];
  const facts = personColumns(table).filter(
    column => personFact(column) && !personId(column) && !personRecord(column)
  );
  return [...new Set([...freeText(table), ...facts])].filter(column => !keptText.includes(column));
}

export type Removal = Readonly<{ table: string; column: string; statement: string; rest: string }>;

/** The parts of a list; a comma inside brackets does not end a part. */
function listed(clause: string): string[] {
  const parts = [''];
  let depth = 0;
  for (const sign of clause) {
    if (sign === '(') depth += 1;
    if (sign === ')') depth -= 1;
    if (sign === ',' && depth === 0) parts.push('');
    else parts[parts.length - 1] += sign;
  }
  return parts;
}

/** pattern check: assignments of 'update public.table t set ... from|where' in the erase blocks. */
export function removals(): Removal[] {
  return erasure()
    .split(';')
    .flatMap(sql => {
      const found =
        /^\s*(update public\."?(\w+)"? t set )([\s\S]*?)(\s(?:from|where)\s[\s\S]*)$/u.exec(sql);
      if (!found) return [];
      const [statement, start, table, clause, end] = found;
      const assignments = listed(clause);
      return assignments.map((assignment, index) => {
        const others = assignments.filter((_, other) => other !== index).join(',');
        const column = assignment.split('=')[0].replaceAll('"', '').trim();
        return { table, column, statement, rest: others ? `${start}${others.trim()}${end}` : '' };
      });
    });
}
