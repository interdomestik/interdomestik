import assert from 'node:assert/strict';
import { spawn, type SpawnOptions } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { withDisposableClient } from '../../src/disposable-client';
import * as schema from '../../src/schema';
import { classifyJournalBaseline } from '../../src/seed-first-build';
import { quoteIdentifier } from '../rls-test-connection';
import {
  migrateJournal,
  scratchServerMissing,
  withScratchDatabase,
  type ScratchClient,
} from './scratch-database';
import { checkSeedScratchRoles } from './seed-golden-first-build-role-preflight';
import { observeSeedWire, type SeedStatement, type SeedWireObserver } from './seed-wire-observer';

export const migrations = fileURLToPath(new URL('../../drizzle', import.meta.url));
const cwd = new URL('../../', import.meta.url);
const completeLine = /^✅ Seed Complete \[golden\]$/gm;
export const claim = 'first-build-claimed';
const childTimeout = 40_000;
export const testTimeout = 75_000;

export function seedScratchSkipReason() {
  return scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY');
}

export function deferred() {
  let resolve = (): void => undefined;
  const promise = new Promise<void>(done => {
    resolve = done;
  });
  return { promise, resolve };
}

type ScratchWork<T> = (client: ScratchClient, admin: ScratchClient, url: URL) => Promise<T>;

export function withSeedScratch<T>(work: ScratchWork<T>) {
  let pg17 = false;
  return withScratchDatabase(
    'seed_b2',
    async (client, admin, url) => {
      if (!pg17) return work(client, admin, url);
      await client`create schema auth`;
      await client`create table auth.users (id uuid primary key)`;
      await client`create schema extensions`;
      await client`create extension btree_gist with schema extensions`;
      await client`grant usage on schema public to anon, authenticated, service_role`;
      const writer = login(url);
      await client.unsafe(`grant usage on schema auth, extensions to ${writer}`);
      await client.unsafe(`grant select on auth.users to ${writer}`);
      await client.unsafe(`alter default privileges for role ${writer} in schema public
          grant all on tables to anon, authenticated, service_role`);
      await client.unsafe(`alter default privileges for role ${writer} in schema public
          grant all on sequences to anon, authenticated, service_role`);
      await client.unsafe(`alter role ${writer} in database ${quoteIdentifier(url.pathname.slice(1))}
          set search_path = "$user", public, extensions`);
      // The migrator must connect with the new role/database default.
      await client.end();
      const options = { applicationName: 'seed_b2_pg17' };
      return withDisposableClient(url.toString(), options, client => work(client, admin, url));
    },
    {
      loopbackOnly: true,
      async beforeCreate(admin) {
        pg17 = await checkSeedScratchRoles(admin);
      },
    }
  );
}

export function withFullJournal<T>(work: ScratchWork<T>) {
  return withSeedScratch(async (client, admin, url) => {
    await migrateJournal(client, migrations);
    return work(client, admin, url);
  });
}

export async function approvedBaseline(client: ScratchClient) {
  const result = await drizzle(client, { schema }).transaction(tx => classifyJournalBaseline(tx));
  assert.deepEqual(
    result,
    { baseline: true },
    'the positive scratch must classify before testing a mutation'
  );
}

export async function withObserver<T>(
  url: URL,
  work: (observer: SeedWireObserver) => Promise<T>,
  hook?: NonNullable<Parameters<typeof observeSeedWire>[1]>
) {
  const observer = await observeSeedWire(url, hook);
  try {
    const result = await work(observer);
    assert.equal(observer.errors.length, 0, 'wire observer completed without protocol errors');
    return result;
  } finally {
    await observer.close();
  }
}

function childEnv(url: URL): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH,
    DATABASE_URL: url.toString(),
    DATABASE_URL_RLS: url.toString(),
    NODE_ENV: 'test',
    PGHOST: url.hostname,
    PGPORT: url.port || '5432',
    PGUSER: decodeURIComponent(url.username),
    PGDATABASE: url.pathname.slice(1),
    PGHOSTADDR: '',
    PGOPTIONS: '',
    PGSERVICE: '',
    PGSERVICEFILE: '',
    PGUSERNAME: '',
    PGPASSWORD: '',
    PGAPPNAME: 'seed_b2_child',
    // postgres.js uses an empty value for the default and rejects libpq's 'any'.
    PGTARGETSESSIONATTRS: '',
    REQUIRE_RLS_INTEGRATION: '0',
    SEED_TARGET_CONFIRM: '',
    SEED_TARGET_SSL_ROOT_CERT: '',
    SUPABASE_URL: '',
    NEXT_PUBLIC_SUPABASE_URL: '',
    SUPABASE_PROJECT_REF: '',
    SUPABASE_REF: '',
    SUPABASE_PROJECT_ID: '',
    VERCEL_ENV: '',
    USERNAME: '',
    USER: '',
    LOGNAME: '',
    E2E_PASSWORD: '',
    DB_TRANSACTION_POOLER: '0',
    DB_RLS_ROLE: '',
    DB_MAX_CONNECTIONS: '1',
    DB_MAX_LIFETIME: '1800',
    DB_IDLE_TIMEOUT: '20',
    DB_CONNECT_TIMEOUT: '5',
    VERCEL: '0',
  };
}

type ChildResult = Awaited<ReturnType<typeof startChild>['done']>;
export function startChild(
  url: URL,
  options: { source?: string; env?: Partial<NodeJS.ProcessEnv>; ipc?: boolean } = {}
) {
  const argv =
    options.source === undefined
      ? ['src/seed.ts', 'golden']
      : ['--input-type=module', '--eval', options.source];
  const spawnOptions: SpawnOptions = {
    cwd,
    env: { ...childEnv(url), ...options.env },
    stdio: options.ipc ? ['ignore', 'pipe', 'pipe', 'ipc'] : ['ignore', 'pipe', 'pipe'],
    timeout: childTimeout,
  };
  const child = spawn(process.execPath, ['--import', 'tsx', ...argv], spawnOptions);
  assert.ok(child.stdout && child.stderr, 'seed child exposes both output streams');
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => {
    stdout += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', chunk => {
    stderr += chunk;
  });
  const done = new Promise<{
    code: number | null;
    signal: NodeJS.Signals | null;
    stdout: string;
    stderr: string;
  }>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  return { child, done };
}

function childDiagnostics({ code, signal, stdout, stderr }: ChildResult) {
  return `seed child exit=${code} signal=${signal}\nstdout:\n${stdout}\nstderr:\n${stderr}`.replace(
    /postgres(?:ql)?:\/\/[^\s"'`]+/gi,
    '[redacted database URL]'
  );
}

export function assertOutput(result: ChildResult, code: number, line: string) {
  const diagnostic = childDiagnostics(result);
  assert.equal(result.code, code, diagnostic);
  assert.ok(
    result.stdout.includes(line) || result.stderr.includes(line),
    `expected seed output ${line}\n${diagnostic}`
  );
  assert.equal(
    [...result.stdout.matchAll(completeLine)].length,
    code === 0 && line === '✅ Seed Complete [golden]' ? 1 : 0,
    diagnostic
  );
}

export function assertNoWrites(statements: readonly SeedStatement[]) {
  assert.equal(statements.filter(statement => statement.write).length, 0);
}

export async function contentHashes(client: ScratchClient) {
  const relations = await client<{ name: string }[]>`
    select c.relname as name from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') order by c.relname
  `;
  const hashes: Record<string, string> = {};
  // Read one relation at a time through the scratch writer connection.
  await relations.reduce(async (previous, { name }) => {
    await previous;
    const [row] = await client.unsafe<{ hash: string }[]>(`
      select md5(coalesce(string_agg(to_jsonb(r)::text, chr(10) order by to_jsonb(r)::text collate "C"), '')) as hash
      from public.${quoteIdentifier(name)} r
    `);
    hashes[name] = row.hash;
  }, Promise.resolve());
  return hashes;
}

export async function readReceipt(client: ScratchClient) {
  const [row] = await client<{ version: string; mode: string }[]>`
    select version, mode from public.seed_meta where id = 1
  `;
  return row;
}

export async function readUsers(client: ScratchClient) {
  const [row] = await client<{ count: number }[]>`select count(*)::int as count from public."user"`;
  return row.count;
}

export const isClaim = ({ text }: SeedStatement) =>
  /^\s*insert into public\.seed_meta\b/i.test(text);
export const isReceipt = ({ text }: SeedStatement) => /^\s*update public\.seed_meta\b/i.test(text);
export const isFixture = ({ text }: SeedStatement) =>
  /^\s*set transaction isolation level read committed\b/i.test(text);

export async function observedBlock(observer: SeedWireObserver, reason: string) {
  const first = observer.statements.length;
  assertOutput(await startChild(observer.url).done, 1, `SEED_BLOCKED reason=${reason}`);
  assertNoWrites(observer.statements.slice(first));
}

export function login(url: URL) {
  return quoteIdentifier(decodeURIComponent(url.username));
}

export async function setShadowPath(client: ScratchClient, url: URL) {
  await client.unsafe(`alter role ${login(url)} in database ${quoteIdentifier(url.pathname.slice(1))}
    set search_path = shadow, public`);
}

export const importModule = (name: string) =>
  `((m) => m.default ?? m)(await import(${JSON.stringify(name)}))`;
export const realCli = `
  const { runSeedCli } = ${importModule('./src/seed.ts')};
  const { assertSeedTargetAllowed, importSeedDatabase, exitSeed } = ${importModule('./src/seed-target-guard.ts')};
  const { runGoldenFirstBuild } = ${importModule('./src/seed-golden/index.ts')};
`;
export const realCliCall = `
  await runSeedCli(['golden'], process.env, { assertSeedTargetAllowed, runGoldenFirstBuild, exitSeed, console });
`;

export async function assertClaimOnly(client: ScratchClient, initial: Record<string, string>) {
  assert.deepEqual(await readReceipt(client), { version: claim, mode: 'golden' });
  const withoutReceipt = (hashes: Record<string, string>) =>
    Object.entries(hashes).filter(([table]) => table !== 'seed_meta');
  assert.deepEqual(withoutReceipt(await contentHashes(client)), withoutReceipt(initial));
}

export async function within<T>(
  promise: Promise<T>,
  description: string,
  ...children: [Promise<ChildResult>, ...Promise<ChildResult>[]]
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      Promise.all(children).then(results => {
        throw new Error(`${description}\n${results.map(childDiagnostics).join('\n')}`);
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(description)), 15_000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
