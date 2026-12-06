import { withDisposableClient, type DisposableClient } from '../../src/disposable-client';

type FixtureSql = Parameters<Parameters<DisposableClient['begin']>[1]>[0];

const containerUrl =
  /^postgresql:\/\/postgres:[a-f0-9]{48}@127\.0\.0\.1:([1-9][0-9]{0,4})\/postgres$/u;
const markerPattern = /^[a-f0-9]{48}$/u;

function fixtureUrl() {
  const url = process.env.DATABASE_URL ?? '';
  const match = containerUrl.exec(url);
  if (
    !match ||
    match[0] !== url ||
    Number(match[1]) > 65535 ||
    process.env.DATABASE_URL_RLS ||
    process.env.SEED_TARGET_CONFIRM ||
    Object.keys(process.env).some(name => name.startsWith('PG'))
  ) {
    throw new Error('PG17_FIXTURE_TARGET_REFUSED');
  }
  return url;
}

async function requireFixtureSession(sql: FixtureSql, marker: string) {
  const [state] = await sql<{ allowed: boolean }[]>`
    SELECT current_setting('server_version_num') = '170012'
      AND current_database() = 'postgres'
      AND session_user = 'postgres' AND current_user = session_user
      AND NOT pg_catalog.pg_is_in_recovery()
      AND current_setting('transaction_read_only') = 'off'
      AND current_setting('interdomestik.fixture_marker', true) = ${marker}
      AND NOT coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid = pg_backend_pid()), true)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = current_user AND rolcanlogin AND rolsuper) AS allowed
  `;
  if (state?.allowed !== true) throw new Error('PG17_FIXTURE_SESSION_REFUSED');
}

async function inspectRoles(sql: FixtureSql) {
  const [state] = await sql<
    {
      scratch_databases: number;
      temporary_roles: number;
      platform_roles: number;
      verified_wp12_roles: number;
    }[]
  >`
    SELECT (SELECT count(*)::int FROM pg_catalog.pg_database
      WHERE datname NOT IN ('postgres','template0','template1')) AS scratch_databases,
      count(*) FILTER (WHERE rolname !~ '^pg_'
        AND rolname NOT IN ('postgres','anon','authenticated','service_role'))::int AS temporary_roles,
      count(*) FILTER (WHERE rolname IN ('anon','authenticated','service_role'))::int AS platform_roles,
      count(*) FILTER (WHERE rolname IN
          ('interdomestik_wp12_guard','interdomestik_wp12_receipt_writer','interdomestik_wp12_verifier')
        AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper
        AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication)::int AS verified_wp12_roles
    FROM pg_catalog.pg_roles
  `;
  if (!state) throw new Error('PG17_FIXTURE_POSTURE_REFUSED');
  return state;
}

async function prepare(sql: FixtureSql) {
  const state = await inspectRoles(sql);
  if (state.scratch_databases !== 0 || state.temporary_roles !== 0 || state.platform_roles !== 0) {
    throw new Error('PG17_FIXTURE_INITIAL_POSTURE_REFUSED');
  }
  await sql`ALTER ROLE postgres NOREPLICATION`;
  await sql`CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS`;
  await sql`CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS`;
  await sql`CREATE ROLE service_role NOLOGIN NOSUPERUSER BYPASSRLS`;
  return 'PG17 fixture: version=170012';
}

async function cleanup(sql: FixtureSql) {
  const before = await inspectRoles(sql);
  if (
    before.scratch_databases !== 0 ||
    before.platform_roles !== 3 ||
    before.temporary_roles !== 3 ||
    before.verified_wp12_roles !== 3
  ) {
    throw new Error('PG17_FIXTURE_CLEANUP_POSTURE_REFUSED');
  }
  // Migration 0114 creates the exact three NOLOGIN roles verified above.
  await sql`DROP ROLE interdomestik_wp12_guard, interdomestik_wp12_receipt_writer, interdomestik_wp12_verifier`;
  const after = await inspectRoles(sql);
  if (after.scratch_databases !== 0 || after.temporary_roles !== 0) {
    throw new Error('PG17_FIXTURE_CLEANUP_RESIDUE');
  }
  return 'PG17 fixture residue: scratch_databases=0 temporary_roles=0';
}

async function run() {
  const [mode, ...extra] = process.argv.slice(2);
  if ((mode !== 'prepare' && mode !== 'cleanup') || extra.length) {
    throw new Error('PG17_FIXTURE_OPERATION_REFUSED');
  }
  const url = fixtureUrl();
  const marker = process.env.INTERDOMESTIK_PG17_FIXTURE_MARKER ?? '';
  if (!markerPattern.test(marker)) throw new Error('PG17_FIXTURE_MARKER_REFUSED');
  return withDisposableClient(url, { applicationName: 'staging_pg17_container' }, client =>
    client.begin('isolation level serializable', async sql => {
      await requireFixtureSession(sql, marker);
      return mode === 'prepare' ? prepare(sql) : cleanup(sql);
    })
  );
}

void run().then(
  summary => console.log(summary),
  () => {
    console.error('PG17 fixture refused the operation.');
    process.exitCode = 1;
  }
);
