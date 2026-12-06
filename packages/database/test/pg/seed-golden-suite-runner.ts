import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { withDisposableClient } from '../../src/disposable-client';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../../src/release-postgres-version';
import { assertDisposableTarget } from '../../src/seed-target-guard';
import { type GoldenRole, withGoldenSuiteRoles } from './seed-golden-suite-lifecycle';

const files = [
  'test/pg/seed-golden-first-build-baseline.test.ts',
  'test/pg/seed-golden-first-build-admission.test.ts',
  'test/pg/seed-golden-first-build-sessions.test.ts',
  'test/pg/seed-golden-first-build-search-path.test.ts',
  'test/pg/seed-golden-first-build-transactions.test.ts',
];
const lockName = 'interdomestik:golden-seed-api-roles';

function runTests() {
  return new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', '--test', '--test-concurrency=1', ...files],
      {
        cwd: fileURLToPath(new URL('../../', import.meta.url)),
        stdio: 'inherit',
        env: process.env,
      }
    );
    const stopInt = () => {
      child.kill('SIGINT');
    };
    const stopTerm = () => {
      child.kill('SIGTERM');
    };
    process.on('SIGINT', stopInt);
    process.on('SIGTERM', stopTerm);
    const cleanup = () => {
      process.removeListener('SIGINT', stopInt);
      process.removeListener('SIGTERM', stopTerm);
    };
    child.once('error', error => {
      cleanup();
      reject(error);
    });
    child.once('close', (code, signal) => {
      cleanup();
      if (code === 0 && signal === null) resolve();
      else reject(new Error(`Golden seed suite failed (${signal ?? code})`));
    });
  });
}

async function main() {
  assert.deepEqual(process.argv.slice(2), files, 'golden runner requires the exact five suites');
  const url = process.env.DATABASE_URL;
  if (!url) {
    assert.notEqual(
      process.env.REQUIRE_JOURNAL_SCHEMA_PARITY,
      '1',
      'golden suite requires DATABASE_URL'
    );
    return runTests();
  }
  // Never opt a shared CI/remote target into cluster role creation.
  const pg = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => key.startsWith('PG'))
  );
  assertDisposableTarget({ ...pg, DATABASE_URL: url });
  await withDisposableClient(url, { applicationName: 'golden_suite_roles' }, async admin => {
    let lockPid: number | undefined;
    const read = async () => {
      const [{ pid }] = await admin`select pg_backend_pid()::int as pid`;
      assert.equal(pid, lockPid, 'golden fixture uses the session holding its advisory lock');
      const roles = await admin<GoldenRole[]>`
      select oid::text as oid, rolname::text as name, rolcanlogin as login, rolsuper as superuser,
        rolbypassrls as bypass, rolcreatedb as "createDb", rolcreaterole as "createRole",
        rolreplication as replication, rolinherit as "inherit",
        (select count(*)::int from pg_catalog.pg_auth_members m where m.roleid=r.oid or m.member=r.oid) as memberships
      from pg_catalog.pg_roles r where rolname in ('anon','authenticated','service_role') order by rolname
      `;
      return [...roles];
    };
    await withGoldenSuiteRoles(
      {
        async checkVersion() {
          const [{ version }] =
            await admin`select current_setting('server_version_num')::int as version`;
          assert.equal(version, RELEASE_PROOF_POSTGRES_VERSION, 'golden fixture requires PG17.12');
        },
        async lock() {
          const [{ acquired, pid }] = await admin`select pg_backend_pid()::int as pid,
          pg_try_advisory_lock(hashtextextended(${lockName},0)) as acquired`;
          lockPid = pid;
          return acquired;
        },
        async unlock() {
          const [{ released }] =
            await admin`select pg_advisory_unlock(hashtextextended(${lockName},0)) as released`;
          assert.equal(released, true, 'golden fixture retained its advisory lock');
        },
        read,
        async create() {
          await admin.begin(async sql => {
            await sql`create role anon nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit`;
            await sql`create role authenticated nologin nosuperuser nobypassrls nocreatedb nocreaterole noreplication inherit`;
            await sql`create role service_role nologin nosuperuser bypassrls nocreatedb nocreaterole noreplication inherit`;
          });
        },
        async drop() {
          await admin`drop role anon, authenticated, service_role`;
        },
      },
      runTests
    );
  });
}

void main().catch(error => {
  console.error(
    error instanceof AggregateError ? 'GOLDEN_SUITE_CLEANUP_FAILED' : 'GOLDEN_SUITE_REFUSED'
  );
  process.exitCode = 1;
});
