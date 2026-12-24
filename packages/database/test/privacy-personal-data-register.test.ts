// The register names every place that holds data of a person. It is compared with the newest schema
// snapshot, which the journal parity check keeps equal to the migrated database.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { procedureBlock } from './privacy-rights.fixture';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const read = (file: string) => readFileSync(path.join(root, file), 'utf8');

type Entry = Readonly<{
  class: string;
  holds: 'member' | 'staff' | 'company' | 'none';
  erasure: 'delete' | 'anonymise' | 'keep' | 'none';
  /** `yes`, or the reason why the export leaves the table out. */
  exported: string;
  personColumns: readonly string[];
  reason: string;
}>;
type Table = Readonly<{
  name: string;
  columns: Readonly<Record<string, unknown>>;
  foreignKeys: Readonly<Record<string, { tableTo: string; columnsFrom: readonly string[] }>>;
}>;

const unquoted = (cell: string) => cell.replaceAll('`', '');

/** The rows of one table of the register page, cell by cell. */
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

const buckets = registerRows('Buckets').map(([name, family]) => ({ name: unquoted(name), family }));
const register = Object.fromEntries(
  registerRows('Tables').map(([name, group, holds, erasure, exported, columns, reason]) => [
    unquoted(name),
    {
      class: group,
      holds: holds as Entry['holds'],
      erasure: erasure as Entry['erasure'],
      exported,
      personColumns: columns === '–' ? [] : unquoted(columns).split(', '),
      reason: reason === '–' ? '' : reason,
    },
  ])
) as Record<string, Entry>;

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

function newestSchema(): Table[] {
  const meta = 'packages/database/drizzle/meta';
  const newest = readdirSync(path.join(root, meta))
    .filter(name => name.endsWith('_snapshot.json'))
    .toSorted()
    .at(-1);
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

const writes = (block: string, table: string) =>
  new RegExp(String.raw`(?:delete from|update|insert into) public\."?${table}"?\s`, 'u').test(
    block
  );
const reads = (block: string, table: string) =>
  new RegExp(String.raw`(?:from|join) public\."?${table}"?\s`, 'u').test(block);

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

test('the statements do what the register says', () => {
  const erase = ['erase-account', 'erase-cases', 'record']
    .map(name => procedureBlock(name))
    .join('');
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
    [...(families ?? '').matchAll(/'([a-z_-]+)'/gu)].map(match => match[1]).toSorted(),
    buckets.map(({ family }) => family).toSorted()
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
  assert.deepEqual([...new Set(created)].toSorted(), buckets.map(({ name }) => name).toSorted());
});
