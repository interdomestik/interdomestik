// The register names every place that holds data of a person. It is compared with the newest schema
// snapshot, which the journal parity check keeps equal to the migrated database.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { buckets, read, register, root, type Entry } from './privacy-register.fixture';
import { procedureBlock } from './privacy-rights.fixture';

type Table = Readonly<{
  name: string;
  columns: Readonly<Record<string, { type?: string }>>;
  checkConstraints?: Readonly<Record<string, { value: string }>>;
  foreignKeys: Readonly<Record<string, { tableTo: string; columnsFrom: readonly string[] }>>;
}>;

const personId =
  /(?:^|_)(?:user|member|recipient|owner|actor|agent|staff|recorder|reviewer|decider|verifier|collector|issuer|receiver|subject|sender|author|uploader|converter|grantor|grantee|referrer|referred|operator|buyer|customer)(?:_user)?_?id$/iu;
const personAct = /_by(?:_id|_user_id|_staff_id|_member_id)?$/iu;
const personFact =
  /(?:^|_)(?:name|email|hmac|phone|mobile|address|contact|image|birth\w*|iban|password|ip|ipaddress|user_?agent|endpoint|mailbox_commitment|qr_code_token)$|email/iu;
const personRecord =
  /^(?:claim|lead|subscription|document|roster_entry|import_row|row|case|handoff|payment|sale|account|session|registration|handover_intent|intent|entity|token|period)_?id$/iu;
const personPatterns = [personId, personAct, personFact, personRecord];

/** The columns of a table that point to a person, name one, or point to a record about one. */
export function personColumns(table: Table): string[] {
  const references = new Set(
    Object.values(table.foreignKeys)
      .filter(key => key.tableTo === 'user')
      .flatMap(key => key.columnsFrom)
  );
  return Object.keys(table.columns).filter(
    column =>
      !/(?:^|_)tenant_id$/u.test(column) &&
      (references.has(column) || personPatterns.some(pattern => pattern.test(column)))
  );
}

const internalText =
  /(?:^|_)id$|Id$|_(?:key|hash|sha256|version|versions|code|ref|token|currency|path|bucket)$|^(?:bucket|currency|currency_code|locale)$/u;

/** Text and JSON columns that can hold free words: no reference, no key and no fixed list. */
export function freeText(table: Table): string[] {
  const keys = new Set(Object.values(table.foreignKeys).flatMap(key => key.columnsFrom));
  const checks = Object.values(table.checkConstraints ?? {}).map(({ value }) => value);
  return Object.entries(table.columns)
    .filter(([name, { type = '' }]) => {
      const fixed = [`"${name}" in (`, `"${name}" = '`];
      return (
        /^(?:text|varchar|character varying|json)/u.test(type) &&
        !keys.has(name) &&
        !internalText.test(name) &&
        !checks.some(check => fixed.some(form => check.includes(form)))
      );
    })
    .map(([name]) => name);
}

/** The columns that an update of the statements sets in this table. */
function erasedColumns(sql: string, table: string): Set<string> {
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

function newestSchema(): Table[] {
  const meta = 'packages/database/drizzle/meta';
  const newest = readdirSync(path.join(root, meta))
    .filter(name => name.endsWith('_snapshot.json'))
    .reduce((last, name) => (name > last ? name : last), '');
  const snapshot: { tables: Record<string, Table> } = JSON.parse(read(`${meta}/${newest}`));
  return Object.values(snapshot.tables);
}

/** What the register does not cover, in words that name the table and the column. */
export function uncovered(tables: readonly Table[], entries: Record<string, Entry>): string[] {
  const names = new Set(tables.map(({ name }) => name));
  const stale = Object.keys(entries).filter(name => !names.has(name));
  return [
    ...stale.map(name => `${name}: in the register, not in the schema`),
    ...tables.flatMap(table => {
      const found = personColumns(table);
      const entry = Object.hasOwn(entries, table.name) ? entries[table.name] : undefined;
      if (!entry) return found.length > 0 ? [`${table.name}: not in the register (${found})`] : [];
      const missing = found.filter(column => !entry.personColumns.includes(column));
      const gone = entry.personColumns.filter(column => !found.includes(column));
      return [
        ...missing.map(column => `${table.name}.${column}: new person column`),
        ...gone.map(column => `${table.name}.${column}: no such person column`),
      ];
    }),
  ];
}

/** Whether the SQL text has one of the verbs directly before this table of the public schema. */
const uses = (sql: string, verbs: readonly string[], table: string) => {
  const text = `${sql} `.replaceAll(/\s+/gu, ' ');
  return verbs.some(
    verb => text.includes(`${verb} public.${table} `) || text.includes(`${verb} public."${table}" `)
  );
};
const writes = (sql: string, table: string) =>
  uses(sql, ['delete from', 'update', 'insert into'], table);
const reads = (sql: string, table: string) => uses(sql, ['from', 'join'], table);

test('every table with data of a person is in the register', () => {
  assert.deepEqual(uncovered(newestSchema(), register), []);
});

test('a new table or a new column with a person reference is refused', () => {
  const schema = newestSchema();
  const visits: Table = {
    name: 'office_visits',
    columns: { id: {}, tenant_id: {}, visitor: {}, visited_at: {} },
    foreignKeys: { visitor: { tableTo: 'user', columnsFrom: ['visitor'] } },
  };
  assert.deepEqual(uncovered([...schema, visits], register), [
    'office_visits: not in the register (visitor)',
  ]);
  const widened = schema.map(table =>
    table.name === 'claim' ? { ...table, columns: { ...table.columns, witness_phone: {} } } : table
  );
  assert.deepEqual(uncovered(widened, register), ['claim.witness_phone: new person column']);
  const settings: Table = { name: 'office_hours', columns: { id: {}, opens: {} }, foreignKeys: {} };
  assert.deepEqual(uncovered([...schema, settings], register), []);
});

const erasure = () =>
  ['erase-account', 'erase-cases', 'record'].map(name => procedureBlock(name)).join(';');

/** Text about a member that is neither erased nor named on the page as text that stays. */
export function undecidedText(tables: readonly Table[]): string[] {
  const sql = erasure();
  return tables.flatMap(table => {
    const entry = Object.hasOwn(register, table.name) ? register[table.name] : undefined;
    if (entry?.holds !== 'member' || entry.erasure === 'delete') return [];
    const erased = erasedColumns(sql, table.name);
    const text = freeText(table);
    return [
      ...text
        .filter(column => !erased.has(column) && !entry.keptText.includes(column))
        .map(column => `${table.name}.${column}: not decided`),
      ...entry.keptText
        .filter(column => erased.has(column) || !text.includes(column))
        .map(column => `${table.name}.${column}: named as kept text, but it is not`),
    ];
  });
}

test('every text about a member is erased or named as text that stays', () => {
  const schema = newestSchema();
  assert.deepEqual(undecidedText(schema), []);
  const widened = schema.map(table =>
    table.name === 'support_handoffs'
      ? { ...table, columns: { ...table.columns, office_remark: { type: 'text' } } }
      : table
  );
  assert.deepEqual(undecidedText(widened), ['support_handoffs.office_remark: not decided']);
});

test('the statements do what the register says', () => {
  const erase = erasure();
  const exported = procedureBlock('export');
  for (const [name, entry] of Object.entries(register)) {
    if (entry.holds !== 'member') {
      assert.ok(entry.reason, `${name}: no reason`);
      assert.ok(!writes(erase, name), `${name}: written, but holds no data of a member`);
      continue;
    }
    const acts = entry.erasure === 'delete' || entry.erasure === 'anonymise';
    // The audit log only receives the record of the erasure itself.
    if (name !== 'audit_log') assert.equal(writes(erase, name), acts, `${name}: ${entry.erasure}`);
    if (!acts) assert.ok(entry.reason, `${name}: kept without a reason`);
    assert.equal(reads(exported, name), entry.exported === 'yes', `${name}: export`);
    assert.notEqual(entry.exported, 'no', `${name}: left out without a reason`);
  }
});

test('every storage bucket is in the register', () => {
  const families = /export type TenantStorageFamily = ([^;]+);/u.exec(
    read('apps/web/src/lib/storage/tenant-prefix.ts')
  )?.[1];
  assert.deepEqual(
    new Set([...(families ?? '').matchAll(/'([a-z_-]+)'/gu)].map(match => match[1])),
    new Set(buckets.map(({ family }) => family))
  );
  const migrations = 'supabase/migrations';
  const files = readdirSync(path.join(root, migrations)).filter(name => name.endsWith('.sql'));
  const created = files.flatMap(name =>
    [
      ...read(`${migrations}/${name}`).matchAll(
        /insert\s+into\s+storage\.buckets[^;]*?values\s*\(\s*'([^']+)'/giu
      ),
    ].map(match => match[1])
  );
  assert.deepEqual(new Set(created), new Set(buckets.map(({ name }) => name)));
});
