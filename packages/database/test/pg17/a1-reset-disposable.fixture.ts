import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { withDisposableClient, type DisposableClient } from '../../src/disposable-client';
import { bootstrapMigrationLedger } from '../../src/migration-execution-bootstrap';
import type { MigrationExecutionSql as Session } from '../../src/migration-execution-contracts';
import { runSequentially } from '../../src/release-sponsor-sequence';
import { runDisposablePg17Reset } from '../../src/staging-pg17-reset';
import { readResetClosure } from '../../src/staging-pg17-reset/closure';
import {
  runtimeRole,
  scratchPrefix,
  type ResetApproval,
} from '../../src/staging-pg17-reset/contract';
import { readResetEvidence } from '../../src/staging-pg17-reset/evidence';
import { readResetRoots, readResetTables } from '../../src/staging-pg17-reset/inventory';
import { withScratchDatabase } from '../pg/scratch-database';
import { journal, refusal } from './staging-fresh-release.fixture';

const ledgerCount = 118;
const binding = { ref: 'refs/heads/main', sha: process.env.A1_PG17_CHECKOUT_SHA ?? '' };
const fixtureAdmin =
  /^postgresql:\/\/a1_fixture_admin:([a-f0-9]{48})@127\.0\.0\.1:([1-9]\d{0,4})\/postgres$/u;
const options = { applicationName: 'a1_pg17_fixture' };

async function prepareCluster(admin: DisposableClient, marker: string, password: string) {
  const [state] = await admin<{ allowed: boolean }[]>`
    SELECT pg_catalog.current_setting('server_version_num') = '170012'
      AND pg_catalog.current_database() = 'postgres'
      AND session_user = 'a1_fixture_admin' AND current_user = session_user
      AND pg_catalog.current_setting('interdomestik.fixture_marker',true) = ${marker}
      AND NOT pg_catalog.pg_is_in_recovery()
      AND NOT coalesce((SELECT ssl FROM pg_catalog.pg_stat_ssl WHERE pid=pg_backend_pid()),true)
      AND EXISTS (SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname=current_user AND oid=10 AND rolsuper)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname !~ '^pg_' AND oid<>10)
      AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_database
        WHERE datname NOT IN ('postgres','template0','template1')) AS allowed`;
  assert.equal(state?.allowed, true, 'A1 fixture requires a new marked PG17.12 cluster');
  assert.match(password, /^[0-9a-f]{48}$/u);
  await admin.unsafe(`CREATE ROLE postgres LOGIN CREATEROLE BYPASSRLS PASSWORD '${password}'`);
  await admin`GRANT pg_read_all_stats TO postgres WITH SET FALSE, INHERIT TRUE, ADMIN FALSE`;
  await admin`CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS`;
  await admin`CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS`;
  await admin`CREATE ROLE service_role NOLOGIN NOSUPERUSER BYPASSRLS`;
}

export async function onSession<T>(client: DisposableClient, work: (sql: Session) => Promise<T>) {
  const sql = await client.reserve();
  try {
    return await work(sql);
  } finally {
    sql.release();
  }
}

export async function inReadTransaction<T>(
  client: DisposableClient,
  work: (sql: Session) => Promise<T>
) {
  return onSession(client, async sql => {
    await sql`BEGIN READ ONLY`;
    try {
      await sql`SET LOCAL search_path = pg_catalog`;
      await sql`SET LOCAL row_security = off`;
      return await work(sql);
    } finally {
      await sql`ROLLBACK`;
    }
  });
}

export async function assertJournalDependencyPlan(client: DisposableClient) {
  await inReadTransaction(client, async sql => {
    const roots = await readResetRoots(sql);
    const { steps } = await readResetClosure(sql, roots);
    const tables = steps.findIndex(
      step =>
        'roots' in step && step.roots.some(root => root.schema === 'public' && root.kind === 'r')
    );
    assert.ok(tables > 0);
    for (const name of [
      'tenant_entity_boundaries',
      'claim_document_provenance_ok',
      'claim_basis_jurisdiction_appropriate',
    ]) {
      assert.ok(
        steps
          .slice(0, tables)
          .some(step => 'roots' in step && step.roots.some(root => root.name === name)),
        `${name} must be dropped before the application tables`
      );
    }
  });
}

async function installFixture(client: DisposableClient) {
  await client`CREATE SCHEMA auth`;
  await client`CREATE TABLE auth.users (id uuid PRIMARY KEY)`;
  await client`CREATE SCHEMA storage`;
  await client`CREATE TABLE storage.objects (id uuid PRIMARY KEY)`;
  await client`CREATE SCHEMA extensions`;
  await client`CREATE EXTENSION btree_gist WITH SCHEMA extensions`;
  await client`GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role`;
  await client`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role`;
  await client`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role`;

  await onSession(client, async sql => {
    await sql`BEGIN`;
    try {
      await sql`SET LOCAL search_path = pg_catalog`;
      await bootstrapMigrationLedger(sql, 'schema_absent');
      await sql`SET LOCAL search_path = public, extensions, pg_temp`;
      await runSequentially(journal().migrations.slice(0, ledgerCount), async migration => {
        await runSequentially(migration.sql, async statement => {
          await sql.unsafe(statement);
        });
        await sql`INSERT INTO drizzle.__drizzle_migrations (hash,created_at)
          VALUES (${migration.hash},${migration.folderMillis})`;
      });
      await sql`COMMIT`;
    } catch (error) {
      await sql`ROLLBACK`;
      throw error;
    }
  });

  await client`CREATE ROLE ${client(runtimeRole)} LOGIN NOINHERIT`;
  await client`GRANT USAGE ON SCHEMA public TO ${client(runtimeRole)}`;
  await client`GRANT SELECT ON TABLE public.claim_counters TO ${client(runtimeRole)}`;
  await client`GRANT SELECT (id) ON public.tenants TO ${client(runtimeRole)}`;
  await client`INSERT INTO public.claim_counters (tenant_id,year,last_number)
    VALUES ('tenant_mk',2099,177)`;
}

type Setup = Awaited<ReturnType<typeof createFixture>>;

export async function assertUnexpectedReplayRoleRefused({
  maintenance,
  request,
  approval,
  snapshot,
}: Setup) {
  const before = await snapshot();
  const role = maintenance('interdomestik_k1_unexpected');
  let created = false;
  try {
    await refusal(
      () =>
        runDisposablePg17Reset(request(), approval, async phase => {
          if (phase !== 'replaying') return;
          await maintenance`CREATE ROLE ${role} NOLOGIN NOINHERIT`;
          created = true;
        }),
      'A1_RESET_PRESERVATION_DRIFT'
    );
    assert.equal(created, true);
  } finally {
    if (created) await maintenance`DROP ROLE ${role}`;
  }
  assert.deepEqual(await snapshot(), before);
}

export async function assertProtectedStatisticsRefused(
  { connect, snapshot }: Setup,
  run: () => Promise<unknown>
) {
  const before = await snapshot();
  const statistics = () =>
    connect(
      client => client<{ oid: string }[]>`
      SELECT s.oid::text FROM pg_catalog.pg_statistic_ext s
      WHERE s.stxnamespace = 'storage'::regnamespace AND s.stxname = 'a1_keep'`
    );
  await connect(
    client => client`CREATE STATISTICS storage.a1_keep ON year, last_number
    FROM public.claim_counters`
  );
  try {
    const original = await statistics();
    assert.equal(original.length, 1);
    await refusal(run, 'A1_RESET_DEPENDENCY_REFUSED');
    assert.deepEqual(await statistics(), original);
  } finally {
    await connect(client => client`DROP STATISTICS storage.a1_keep`);
  }
  assert.deepEqual(await snapshot(), before);
}

export async function assertExtraLedgerSequenceRefused(
  { connect, snapshot }: Setup,
  run: () => Promise<unknown>
) {
  const before = await snapshot();
  const sequence = () =>
    connect(
      client => client<{ oid: string; last_value: string; is_called: boolean }[]>`
      SELECT pg_catalog.to_regclass('drizzle.a1_extra')::oid::text AS oid,
        last_value::text, is_called FROM drizzle.a1_extra`
    );
  await connect(
    client => client`CREATE SEQUENCE drizzle.a1_extra
    OWNED BY drizzle.__drizzle_migrations.created_at`
  );
  try {
    const original = await sequence();
    assert.equal(original.length, 1);
    await refusal(run, 'A1_RESET_DEPENDENCY_REFUSED');
    assert.deepEqual(await sequence(), original);
  } finally {
    await connect(client => client`DROP SEQUENCE drizzle.a1_extra`);
  }
  assert.deepEqual(await snapshot(), before);
}

async function createFixture(maintenance: DisposableClient, url: URL, marker: string) {
  url.username = 'postgres';
  const selected = journal();
  const provenanceKey = randomBytes(32);
  const [db] = await maintenance<{ oid: string }[]>`
    SELECT oid::text FROM pg_catalog.pg_database WHERE datname=${url.pathname.slice(1)}`;
  assert.ok(db, 'scratch database has a bound OID');
  const connect = <T>(work: (client: DisposableClient) => Promise<T>) =>
    withDisposableClient(url.toString(), options, work);
  await connect(installFixture);
  await connect(assertJournalDependencyPlan);
  const snapshot = () =>
    connect(client =>
      inReadTransaction(client, async sql => {
        const tables = await readResetTables(sql);
        const { evidence } = await readResetEvidence(
          sql,
          tables,
          selected,
          ledgerCount,
          provenanceKey
        );
        return evidence;
      })
    );
  // The 118-entry source predates WP18. Its synthetic policy must never be admitted.
  await connect(
    client => client`CREATE POLICY reset_runtime_anchor ON public.claim_counters
    FOR SELECT TO CURRENT_USER, ${client(runtimeRole)} USING (false)`
  );
  try {
    await refusal(snapshot, 'A1_RESET_AUTHORITY_REFUSED');
  } finally {
    await connect(client => client`DROP POLICY reset_runtime_anchor ON public.claim_counters`);
  }
  const approval: ResetApproval = {
    binding,
    marker,
    databaseOid: db.oid,
    ledgerCount,
    evidence: await snapshot(),
  };
  const request = (signal = new AbortController().signal) => ({
    url: url.toString(),
    binding,
    journal: selected,
    provenanceKey,
    signal,
  });
  return { maintenance, connect, approval, snapshot, request };
}

export async function withA1Fixture(work: (fixture: Setup) => Promise<void>) {
  const adminUrl = process.env.A1_PG17_ADMIN_URL ?? '';
  const marker = process.env.A1_PG17_MARKER ?? '';
  const match = fixtureAdmin.exec(adminUrl);
  if (
    !match?.[0] ||
    match[0] !== adminUrl ||
    Number(match[2]) > 65535 ||
    !/^[0-9a-f]{40}$/u.test(binding.sha) ||
    !/^[a-f0-9]{48}$/u.test(marker) ||
    marker === match[1] ||
    Object.keys(process.env).some(name => name.startsWith('PG'))
  ) {
    throw new Error('A1_PG17_FIXTURE_TARGET_REFUSED');
  }
  await withDisposableClient(adminUrl, options, admin => prepareCluster(admin, marker, match[1]));
  await withScratchDatabase(
    scratchPrefix,
    async (client, maintenance, url) => {
      await client.end();
      await work(await createFixture(maintenance, url, marker));
    },
    { adminUrl, loopbackOnly: true, owner: 'postgres' }
  );
}
