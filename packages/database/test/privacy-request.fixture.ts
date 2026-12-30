import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { withDisposableCleanup, withDisposableClient } from '../src/disposable-client';
import { runSequentially } from './in-order';
import { migrateJournalThrough } from './journal-prefix.support';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { insertRows, seedPrivacyRights, subject, tenant } from './privacy-rights.fixture';
import {
  privacyCall,
  registerPrivacyCall,
  type CommandConnection,
} from './privacy-request-call.fixture';
import { otherTenant, type Row } from './privacy-rights-persons.fixture';
import { quoteIdentifier, quoteSqlLiteral } from './rls-test-connection';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

/** A second tenant with a person of the same name as the subject. */
export const other = { tenant: otherTenant, user: 'privacy-test-namesake' };

export type Line = Readonly<{
  item: string;
  name: string;
  n: number | null;
  facts: Record<string, unknown> | null;
}>;
type PrivacyCapability = 'operator' | 'approver';

export type Bench = Readonly<{
  url: URL;
  admin: postgres.Sql;
  operator: postgres.Sql;
  approver: postgres.Sql;
  /** A second superuser connection: it holds a lock while `admin` looks on. */
  second: postgres.Sql;
  commandConnection: Record<PrivacyCapability, CommandConnection>;
}>;

export const digest = (text: string) => createHash('sha256').update(text).digest('hex');

const literal = (value: string | readonly string[]): string =>
  typeof value === 'string'
    ? quoteSqlLiteral(value)
    : `array[${value.map(quoteSqlLiteral).join(', ')}]::text[]`;

export type Request = {
  number: string;
  tenant: string;
  user: string;
  kind: string;
  cases: readonly string[];
  email: string;
};
export const requestOf = (values: Partial<Request> = {}): Request => ({
  number: `request-${randomUUID()}`,
  tenant,
  user: subject.user,
  kind: 'export',
  cases: [],
  email: subject.email,
  ...values,
});

/** The operator types SQL in `psql`, one statement with its values, so the test does the same. */
export function openText({ number, tenant: home, user, kind, cases, email }: Request): string {
  const proof = digest(`${number}:${email}`);
  const values = [number, home, user, kind, cases, proof].map(literal).join(', ');
  return `select public.privacy_open(${values})`;
}

export async function review(client: postgres.Sql, number: string): Promise<Line[]> {
  return privacyCall<Line>(client, 'review', { request: number });
}

export async function openAndReview(bench: Bench, values: Partial<Request> = {}) {
  const request = requestOf(values);
  await bench.operator.unsafe(openText(request));
  return { number: request.number, lines: await review(bench.operator, request.number) };
}

/** The count of one line; 0 when the review has no such line. */
export const countOf = (lines: readonly Line[], item: string, name: string) =>
  lines.find(line => line.item === item && line.name === name)?.n ?? 0;

/** The holders of one file, as `table key`, marked when the row is of another tenant. */
export function holdersOf(lines: readonly Line[], path: string): string[] {
  const facts = lines.find(line => line.item === 'file' && line.name === digest(path))?.facts;
  const holders = (facts?.holders ?? []) as {
    table: string;
    key: string[];
    sameTenant: boolean;
    inScope: boolean;
  }[];
  return holders.map(
    ({ table, key, sameTenant, inScope }) =>
      `${table} ${key.join('/')}${sameTenant ? '' : ' other-tenant'}${inScope ? ' scope' : ''}`
  );
}

export async function scopeRows(admin: postgres.Sql, number: string, table: string) {
  const rows = await admin<{ key: string; action: string; own: boolean }[]>`
    select array_to_string(row_key, '/') as key, action, own from privacy_scope_rows
    where request_id = ${number} and table_name = ${table} order by 1`;
  return rows.map(({ key, action, own }) => `${key} ${action}${own ? '' : ' named'}`);
}

/** Every row outside the command's own tables, as one digest for each table. */
export async function productRows(admin: postgres.Sql) {
  const tables = await admin<{ name: string }[]>`select relname as name from pg_class
    where relnamespace = 'public'::regnamespace and relkind = 'r' and left(relname, 8) <> 'privacy_'
    order by 1`;
  const found: Record<string, string> = {};
  await runSequentially([...tables], async ({ name }) => {
    const [row] = await admin<{ digest: string }[]>`
      select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by to_jsonb(t)::text), '')) as digest
      from ${admin(name)} t`;
    found[name] = row.digest;
  });
  return found;
}

const isPlain = (value: unknown) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Inserts synthetic rows. The migrator leaves JSON to the caller, so a plain object is text here. */
export const add = (admin: postgres.Sql, ...rows: [string, Row][]) =>
  insertRows(
    admin,
    rows.map(([table, row]): [string, Row] => [
      table,
      Object.fromEntries(
        Object.entries(row).map(([column, value]) => [
          column,
          isPlain(value) ? JSON.stringify(value) : value,
        ])
      ),
    ])
  );

/** Runs `work` with one row changed, then puts the text back. */
export async function changed(
  admin: postgres.Sql,
  change: string,
  back: string,
  work: () => Promise<void>
) {
  await admin.unsafe(change);
  await withDisposableCleanup(
    work,
    async () => {
      await admin.unsafe(back);
    },
    'the test and its way back both failed'
  );
}

/** Runs `work` with one piece of a function taken out: the proof that a test can be red. */
export async function withoutText(
  admin: postgres.Sql,
  routine: string,
  piece: string,
  instead: string,
  work: () => Promise<void>
) {
  const [{ text }] = await admin<{ text: string }[]>`
    select pg_get_functiondef(${routine}::regprocedure) as text`;
  if (text.split(piece).length !== 2) throw new Error(`${routine} does not hold ${piece} once`);
  await changed(
    admin,
    text.replace(piece, () => instead),
    text,
    work
  );
}

/** Check both entry points against the same break in the installed classifier. */
export async function assertMapRefusal(
  { admin, operator }: Bench,
  number: string,
  table: string,
  gaps: string[]
) {
  await assert.rejects(operator.unsafe(openText(requestOf())), { message: 'MAP_INCOMPLETE' });
  await assert.rejects(review(operator, number), { message: 'MAP_INCOMPLETE' });
  assert.deepEqual(
    [...(await admin`select * from privacy_map_gaps() order by 1, 2`)],
    gaps.map(gap => ({ table_name: table, gap }))
  );
}

/** A personal login that has exactly one privacy role; removed afterwards. */
async function withLogin(
  admin: postgres.Sql,
  url: URL,
  capability: PrivacyCapability,
  work: (client: postgres.Sql, commandConnection: CommandConnection) => Promise<void>
) {
  const role = `privacy_${capability}_${randomBytes(6).toString('hex')}`;
  const password = randomUUID();
  const login = new URL(url);
  login.username = role;
  login.password = password;
  await admin.unsafe(`create role ${quoteIdentifier(role)} login nosuperuser nobypassrls
    password ${quoteSqlLiteral(password)}`);
  await withDisposableCleanup(
    async () => {
      await admin.unsafe(
        `grant interdomestik_privacy_${capability} to ${quoteIdentifier(role)} with inherit true, set false`
      );
      const settings = [
        'log_parameter_max_length = 0',
        'log_parameter_max_length_on_error = 0',
        'log_min_messages = warning',
        'log_min_error_statement = panic',
        'log_statement = none',
        'log_min_duration_statement = -1',
        'log_min_duration_sample = -1',
        'log_transaction_sample_rate = 0',
        'debug_print_parse = off',
        'debug_print_rewritten = off',
        'debug_print_plan = off',
        'track_activities = off',
      ];
      await runSequentially(settings, async setting => {
        await admin.unsafe(`alter role ${quoteIdentifier(role)} set ${setting}`);
      });
      const commandConnection: CommandConnection = (onNotice, run) =>
        withDisposableClient(
          login.toString(),
          { applicationName: `${role}_command`, onNotice },
          run
        );
      await withDisposableClient(login.toString(), { applicationName: role }, async client => {
        registerPrivacyCall(client, commandConnection);
        await work(client, commandConnection);
      });
    },
    async () => {
      await admin.unsafe(`drop role ${quoteIdentifier(role)}`);
    },
    'the login and its removal both failed'
  );
}

/** A migrated scratch database with two tenants; false preserves the original 0130 fixture. */
export async function withPrivacyBench(
  t: TestContext,
  prefix: string,
  work: (bench: Bench) => Promise<void>,
  prefixAt: boolean | '0133_wp11_delivery_outcomes' = true
) {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase(prefix, async (admin, _, url) => {
    if (prefixAt === true) await migrateJournal(admin, migrations);
    else await migrateJournalThrough(admin, migrations, prefixAt || '0130_wp13c_privacy_requests');
    await seedPrivacyRights(admin);
    const now = new Date().toISOString();
    await add(admin, [
      'user',
      {
        id: other.user,
        tenant_id: other.tenant,
        name: subject.name,
        email: 'namesake@example.invalid',
        emailVerified: true,
        role: 'member',
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await withLogin(admin, url, 'operator', (operator, exportConnection) =>
      withLogin(admin, url, 'approver', (approver, approvalConnection) =>
        withDisposableClient(url.toString(), { applicationName: 'privacy_second' }, second =>
          work({
            url,
            admin,
            operator,
            approver,
            second,
            commandConnection: { operator: exportConnection, approver: approvalConnection },
          })
        )
      )
    );
  });
}
