// A pattern check finds the written form only; it proves nothing about other forms.
// Read here: the register page, the newest schema snapshot, the statements, source and migration files.
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  buckets,
  erasedColumns,
  erasure,
  freeText,
  mustBeErased,
  newestSchema,
  personColumns,
  read,
  register,
  root,
  type Entry,
  type Table,
} from './privacy-register.fixture';
import { deletionRequest } from './privacy-rights-shared.fixture';
import { subject } from './privacy-rights-persons.fixture';
import { procedureBlock } from './privacy-rights.fixture';

/** pattern check: person columns that personColumns picks, against the register entries. */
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

/** pattern check: one of the verbs directly before public.table in the SQL text. */
const uses = (sql: string, verbs: readonly string[], table: string) => {
  const text = `${sql} `.replaceAll(/\s+/gu, ' ');
  return verbs.some(
    verb => text.includes(`${verb} public.${table} `) || text.includes(`${verb} public."${table}" `)
  );
};
const writes = (sql: string, table: string) =>
  uses(sql, ['delete from', 'update', 'insert into'], table);
const reads = (sql: string, table: string) => uses(sql, ['from', 'join'], table);

test('pattern check: person column names and user foreign keys in the newest snapshot, against the register page', () => {
  assert.deepEqual(uncovered(newestSchema(), register), []);
});

test('pattern check: person column names in the snapshot with office_visits, witness_phone or office_hours added', () => {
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

/** pattern check: freeText columns of member tables, not deleted, in a set list or in kept text. */
export function undecidedText(tables: readonly Table[]): string[] {
  return tables.flatMap(table => {
    const entry = Object.hasOwn(register, table.name) ? register[table.name] : undefined;
    if (entry?.holds !== 'member' || entry.erasure === 'delete') return [];
    const erased = erasedColumns(table.name);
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

test('pattern check: text and JSON column types in the snapshot, in the set lists of the erase blocks or kept text', () => {
  const schema = newestSchema();
  assert.deepEqual(undecidedText(schema), []);
  const confirmations = register.privacy_confirmations;
  assert.ok(confirmations, 'privacy_confirmations is missing from the personal data register');
  assert.equal(confirmations.holds, 'member');
  assert.equal(confirmations.erasure, 'keep');
  assert.match(confirmations.reason, /period: lawyer$/u);
  const widened = schema.map(table =>
    table.name === 'support_handoffs'
      ? { ...table, columns: { ...table.columns, office_remark: { type: 'text' } } }
      : table
  );
  assert.deepEqual(undecidedText(widened), ['support_handoffs.office_remark: not decided']);
});

test('pattern check: delete from, update, insert into in the erase blocks; for member entries from or join in export', () => {
  const erase = erasure();
  const exported = procedureBlock('export');
  for (const [name, entry] of Object.entries(register)) {
    if (entry.holds !== 'member') {
      assert.ok(entry.reason, `${name}: no reason`);
      assert.ok(!writes(erase, name), `${name}: written, but holds no data of a member`);
      continue;
    }
    const acts = entry.erasure === 'delete' || entry.erasure === 'anonymise';
    // audit_log gets the record of the erasure, so its write is not compared here.
    if (name !== 'audit_log') assert.equal(writes(erase, name), acts, `${name}: ${entry.erasure}`);
    if (!acts) assert.ok(entry.reason, `${name}: kept without a reason`);
    assert.equal(reads(exported, name), entry.exported === 'yes', `${name}: export`);
    assert.notEqual(entry.exported, 'no', `${name}: left out without a reason`);
  }
});

test('pattern check: TenantStorageFamily in tenant-prefix.ts, first tuple of each bucket insert in supabase/migrations', () => {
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

const page = () => read('docs/runbooks/privacy-rights-statements.md');
/** One entry for each statement, and for each part of a union. */
const parts = (without = '') =>
  [...page().matchAll(/```sql\n-- block: (\S+)\n([\s\S]*?)```/gu)]
    .filter(([, name]) => name !== without)
    .flatMap(([, , sql]) => sql.replaceAll(/\s+/gu, ' ').split(/;|\bunion(?: all)?\b/u));
/** pattern check: the word after public.table in a statement part. */
function aliases(sql: string, table: string): string[] {
  const found: string[] = [];
  const prefix = 'public.';
  const aliasAfterName = /"? (\w+)/uy;
  let index = sql.indexOf(prefix);
  while (index !== -1) {
    const afterPrefix = index + prefix.length;
    const start = sql[afterPrefix] === '"' ? afterPrefix + 1 : afterPrefix;
    aliasAfterName.lastIndex = start + table.length;
    const alias = sql.startsWith(table, start) ? aliasAfterName.exec(sql) : null;
    if (alias) found.push(alias[1]);
    index = sql.indexOf(prefix, alias ? aliasAfterName.lastIndex : afterPrefix);
  }
  return found;
}

/** The columns a statement names behind one alias. The dot alone is consumed, so schema.table.column counts for the table too. */
const columnsOf = (sql: string, alias: string) =>
  [...sql.matchAll(/\b(\w+)\.(?="?(\w+))/gu)]
    .filter(([, name]) => name === alias)
    .map(([, , column]) => column);

function lastCheckNamesColumn(sql: string, column: string): boolean {
  const boundary = /\b/uy;
  for (const { 0: prefix, index } of sql.matchAll(/\bt\."?/gu)) {
    const start = index + prefix.length;
    if (!sql.startsWith(column, start)) continue;
    boundary.lastIndex = start + column.length;
    if (boundary.test(sql)) return true;
  }
  return false;
}

test('pattern check: alias.entity_id, alias.subject_id and = p.email in the same statement part as public.table alias in the statement blocks', () => {
  const accounts = ['user_id', 'converted_user_id', 'member_user_id'];
  const wrong = newestSchema().flatMap(({ name, columns }) =>
    parts().flatMap(sql =>
      aliases(sql, name).flatMap(alias => {
        const typed = ['entity', 'subject'].filter(
          kind =>
            Object.hasOwn(columns, `${kind}_type`) &&
            columnsOf(sql, alias).includes(`${kind}_id`) &&
            !sql.includes(`${alias}.${kind}_type `)
        );
        const byEmail =
          sql.includes(' = p.email') && /\bemail/u.test(Object.keys(columns).join(' '));
        const linked = accounts.filter(column => Object.hasOwn(columns, column));
        const guarded = linked.every(
          column =>
            sql.includes(`${alias}.${column} is null and`) || sql.includes(`${alias}.${column} <> `)
        );
        return [
          ...typed.map(kind => `${name}: ${kind}_id without its type`),
          ...(byEmail && !guarded ? [`${name}: an e-mail beside an account id`] : []),
        ];
      })
    )
  );
  assert.deepEqual(wrong, []);
});

test('pattern check: alias.column in the same statement part as public.table word of tenant tables in the blocks but path-holders, for tenant_id', () => {
  // The path columns below are left out of this check.
  const path = new Set(['file_path', 'storage_path', 'file_url', 'evidence_file_path']);
  path.add('document_file_path');
  const open = newestSchema()
    .filter(({ columns }) => Object.hasOwn(columns, 'tenant_id'))
    .flatMap(({ name }) =>
      parts('path-holders').flatMap(sql =>
        aliases(sql, name)
          .filter(alias => {
            const columns = columnsOf(sql, alias);
            return !columns.includes('tenant_id') && columns.some(column => !path.has(column));
          })
          .map(alias => `${name} ${alias}: ${sql.trim().slice(0, 80)}`)
      )
    );
  assert.deepEqual(open, []);
});

test('pattern check: public.table t and t.column in block last-check for delete and anonymise entries but domain_event_keys', () => {
  const check = procedureBlock('last-check')
    .replaceAll(/\s+/gu, ' ')
    .split(/\bunion all\b/u);
  const wrong = Object.entries(register).flatMap(([table, { erasure: act, erased }]) => {
    if (act !== 'delete' && act !== 'anonymise') return [];
    const own = check.filter(sql => aliases(sql, table).includes('t')).join(' ');
    // Block 7 inserts domain_event_keys; this case does not ask for it in last-check.
    if (own === '') return table === 'domain_event_keys' ? [] : [`${table}: not checked`];
    return erased
      .filter(column => !lastCheckNamesColumn(own, column))
      .map(column => `${table}.${column}: not checked`);
  });
  assert.deepEqual(wrong, []);
});

test('pattern check: <X>, lowercase :name and the names array in the SQL blocks, value lines and psql line of the page', () => {
  const sql = parts().join(';');
  assert.doesNotMatch(sql, /<[A-Z_]+>/u);
  assert.doesNotMatch(sql, /:'[a-z_]+'|(?<![:[]):[a-z_]+/u);
  const wanted = /names constant text\[\] := array\[([^\]]+)\]/u.exec(sql)?.[1] ?? '';
  const file = [...page().matchAll(/^ +([a-z_]+)=/gmu)].map(([, name]) => name);
  assert.equal(file.length, 5);
  assert.deepEqual(wanted.replaceAll("'", '').split(', '), file);
  const [session] = /psql --[^\n]+/u.exec(page()) ?? [''];
  const options = ['--no-psqlrc', '--no-readline', '--output=session.txt', '--set=HISTFILE='];
  for (const option of options) {
    assert.ok(session.includes(option), `the session misses ${option}`);
  }
});

test('pattern check: update set lists of the erase blocks and mustBeErased names, against the erased lists', () => {
  const tables = newestSchema().filter(({ name }) => Object.hasOwn(register, name));
  for (const table of tables) {
    const { erasure: act, erased } = register[table.name];
    const written = act === 'anonymise' ? erasedColumns(table.name) : new Set<string>();
    assert.deepEqual(new Set(erased), written, table.name);
    if (act !== 'anonymise') continue;
    const missing = mustBeErased(table).filter(column => !erased.includes(column));
    assert.deepEqual(missing, [], table.name);
  }
});

test("pattern check: the first 'metadata: {' of data-deletion/_core.ts, against the keys of the seeded request", () => {
  const source = read('apps/web/src/app/api/privacy/data-deletion/_core.ts');
  const stored = source.split('metadata: {')[1]?.split('}')[0] ?? '';
  const names = stored
    .split(',')
    .map(entry => entry.split(':')[0].trim())
    .filter(name => name !== '');
  assert.deepEqual(names, Object.keys(deletionRequest(subject)));
});
