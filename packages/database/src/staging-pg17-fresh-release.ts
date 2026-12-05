import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { bootstrapMigrationLedger } from './migration-execution-bootstrap';
import type { MigrationExecutionSql } from './migration-execution-contracts';
import { inspectMigrationLedgerCatalog } from './migration-ledger-catalog';
import { sha256, type readReleaseJournal } from './release-migration-journal';
import { assertTransactionalMigration } from './release-migration-sql';
import { verifiedReleaseLedger } from './release-journal-ledger';
import { classifyJournalBaseline } from './seed-first-build/classify';
import { readFirstBuildSchema } from './seed-first-build/fingerprint';
import type { SeedTransaction } from './seed-first-build';

type Journal = ReturnType<typeof readReleaseJournal>;
type Status = 'migrated' | 'already-verified';
const JOURNAL_SHA = '0cba8d8df6ad71e7eccbb0424dede3acdcca304172380855630295eb7765e39a';
const LEDGER_SHA = '842bef0e81bf2373ae1d098eaef56d7848e5f717b63b0903f8931d0c4aee77ae';
const REGISTRY_SHA = 'f0138437180375365479dac9a7af701dc3b3281e72773eda2b6c93c768b8adca';
const HEAD = '0120_wp07_prior_paid_list_revisions';
const PREFIX = 'STAGING_PG17_';
const SAFE_CODES = new Set([
  'ABORTED',
  'JOURNAL_REFUSED',
  'LOCK_CONTENDED',
  'STATE_REFUSED',
  'VERSION_REFUSED',
  'BASELINE_REFUSED',
  'SESSION_CHANGED',
  'EXECUTION_FAILED',
  'COMMIT_UNCERTAIN',
  'CLEANUP_FAILED',
]);

function refuse(code: string): never {
  throw new Error(PREFIX + code);
}

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) refuse('ABORTED');
}

function journalPinsMatch(journal: Journal) {
  return (
    journal.journalSha256 === JOURNAL_SHA &&
    journal.registrySha256 === REGISTRY_SHA &&
    journal.ledgerSha256 === LEDGER_SHA &&
    sha256(JSON.stringify(journal.entries)) === LEDGER_SHA &&
    journal.entries.length === 121 &&
    journal.migrations.length === 121 &&
    journal.entries.at(-1)?.tag === HEAD
  );
}

function validateJournal(journal: Journal) {
  if (!journalPinsMatch(journal)) refuse('JOURNAL_REFUSED');
  for (const [index, migration] of journal.migrations.entries()) {
    const entry = journal.entries[index];
    if (
      entry.idx !== index ||
      migration.hash !== entry.hash ||
      migration.folderMillis !== entry.when ||
      sha256(migration.sql.join('--> statement-breakpoint')) !== entry.hash
    )
      refuse('JOURNAL_REFUSED');
    for (const statement of migration.sql) assertTransactionalMigration(statement);
  }
}

async function requireSession(sql: MigrationExecutionSql, pid: number) {
  const [state] = await sql<
    {
      pid: number;
      version: number;
      origin: boolean;
      primary: boolean;
      login: boolean;
    }[]
  >`SELECT pg_catalog.pg_backend_pid()::int AS pid,
    pg_catalog.current_setting('server_version_num')::int AS version,
    pg_catalog.current_setting('session_replication_role') = 'origin' AS origin,
    NOT pg_catalog.pg_is_in_recovery() AS primary,
    session_user = current_user AS login`;
  if (!state || state.pid !== pid) refuse('SESSION_CHANGED');
  if (state.version !== 170012) refuse('VERSION_REFUSED');
  if (!state.origin || !state.primary || !state.login) refuse('STATE_REFUSED');
}

async function requireEmptyPlatformData(sql: MigrationExecutionSql) {
  const [relations] = await sql<{ auth: boolean; storage: boolean }[]>`
    SELECT pg_catalog.to_regclass('auth.users') IS NOT NULL AS auth,
      pg_catalog.to_regclass('storage.objects') IS NOT NULL AS storage`;
  if (relations?.auth) {
    const [row] = await sql<
      { present: boolean }[]
    >`SELECT EXISTS (SELECT 1 FROM auth.users) AS present`;
    if (row?.present !== false) refuse('STATE_REFUSED');
  }
  if (relations?.storage) {
    const [row] = await sql<{ present: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM storage.objects) AS present`;
    if (row?.present !== false) refuse('STATE_REFUSED');
  }
}

async function requireFreshPublic(sql: MigrationExecutionSql) {
  const [state] = await sql<{ empty: boolean; runtime: boolean; owner: boolean; acl: boolean }[]>`
    SELECT NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_type t JOIN pg_catalog.pg_namespace n ON n.oid=t.typnamespace
        WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_operator o JOIN pg_catalog.pg_namespace n ON n.oid=o.oprnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_collation o JOIN pg_catalog.pg_namespace n ON n.oid=o.collnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_conversion o JOIN pg_catalog.pg_namespace n ON n.oid=o.connamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_opclass o JOIN pg_catalog.pg_namespace n ON n.oid=o.opcnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_opfamily o JOIN pg_catalog.pg_namespace n ON n.oid=o.opfnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_statistic_ext o JOIN pg_catalog.pg_namespace n ON n.oid=o.stxnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_config o JOIN pg_catalog.pg_namespace n ON n.oid=o.cfgnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_dict o JOIN pg_catalog.pg_namespace n ON n.oid=o.dictnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_parser o JOIN pg_catalog.pg_namespace n ON n.oid=o.prsnamespace WHERE n.nspname='public'
      UNION ALL SELECT 1 FROM pg_catalog.pg_ts_template o JOIN pg_catalog.pg_namespace n ON n.oid=o.tmplnamespace WHERE n.nspname='public'
    ) AS empty,
    EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='interdomestik_runtime_rls') AS runtime,
    (SELECT n.nspowner='pg_database_owner'::regrole FROM pg_catalog.pg_namespace n
      WHERE n.nspname='public') AS owner,
    NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles r
      WHERE NOT r.rolsuper AND r.rolname NOT IN (current_user,'pg_database_owner')
      AND pg_catalog.has_schema_privilege(r.oid,'public','CREATE')) AS acl`;
  if (state?.empty !== true || state.runtime !== false || !state.owner || !state.acl)
    refuse('STATE_REFUSED');
  await requireEmptyPlatformData(sql);
}

async function requireExclusiveSession(sql: MigrationExecutionSql) {
  const [state] = await sql<{ visible: boolean; isolated: boolean }[]>`
    SELECT pg_catalog.pg_has_role(current_user,'pg_read_all_stats','USAGE') AS visible,
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity s
        WHERE s.pid <> pg_catalog.pg_backend_pid()
          AND (s.datname IS NULL OR s.datname=current_database())
          AND (s.backend_type IS NULL OR s.backend_type='client backend')) AS isolated`;
  if (state?.visible !== true || state.isolated !== true) refuse('STATE_REFUSED');
}

async function baseline(sql: MigrationExecutionSql, journal: Journal) {
  await sql`SET LOCAL search_path = public`;
  const ledger = await verifiedReleaseLedger(sql, journal.migrations).catch(() =>
    refuse('BASELINE_REFUSED')
  );
  if (ledger.length !== 121) refuse('BASELINE_REFUSED');
  // A reserved postgres.js handle intentionally has no pool options or transaction factory.
  // The classifier only needs execute, compiled by the same Drizzle PostgreSQL dialect.
  const dialect = new PgDialect();
  const tx = {
    execute(query: SQL) {
      const compiled = dialect.sqlToQuery(query);
      return sql.unsafe(compiled.sql, compiled.params as Parameters<typeof sql.unsafe>[1]);
    },
  } as unknown as SeedTransaction;
  if (!(await classifyJournalBaseline(tx)).baseline) refuse('BASELINE_REFUSED');
  const schema = await readFirstBuildSchema(tx);
  const [force] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relforcerowsecurity`;
  if (schema.major !== 17 || force?.count !== 46) refuse('BASELINE_REFUSED');
  await requireEmptyPlatformData(sql);
  return { schemaFingerprint: schema.fingerprint, forceFacts: 46 as const };
}

async function apply(sql: MigrationExecutionSql, journal: Journal, signal: AbortSignal) {
  await bootstrapMigrationLedger(sql, 'schema_absent');
  await sql`SET LOCAL search_path = public, extensions, pg_temp`;
  for (const migration of journal.migrations) {
    for (const statement of migration.sql) {
      checkAbort(signal);
      await sql.unsafe(statement);
      if (/^\s*RESET\s+statement_timeout\s*;\s*$/iu.test(statement))
        await sql`SET LOCAL statement_timeout = '45s'`;
    }
    await sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
      VALUES (${migration.hash}, ${migration.folderMillis})`;
  }
}

function redacted(error: unknown, signal: AbortSignal) {
  if (signal.aborted) return new Error(PREFIX + 'ABORTED');
  const message = error instanceof Error ? error.message : '';
  return new Error(
    message.startsWith(PREFIX) && SAFE_CODES.has(message.slice(PREFIX.length))
      ? message
      : PREFIX + 'EXECUTION_FAILED'
  );
}

export async function runPg17FreshReleaseOnSession(
  sql: MigrationExecutionSql,
  journal: Journal,
  signal: AbortSignal
) {
  let locked = false;
  let began = false;
  let committing = false;
  let pid = 0;
  let failure: Error | undefined;
  let result;
  try {
    checkAbort(signal);
    validateJournal(journal);
    const [lock] = await sql<{ locked: boolean; pid: number }[]>`
      SELECT pg_catalog.pg_try_advisory_lock(673167055, -773281837) AS locked,
        pg_catalog.pg_backend_pid()::int AS pid`;
    locked = lock?.locked === true;
    pid = lock?.pid;
    if (!locked) refuse('LOCK_CONTENDED');
    if (!Number.isInteger(pid)) refuse('SESSION_CHANGED');
    await requireSession(sql, pid);
    await requireExclusiveSession(sql);
    await sql`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
    began = true;
    await sql`SET LOCAL statement_timeout = '45s'`;
    const catalog = await inspectMigrationLedgerCatalog(sql);
    let status: Status = 'already-verified';
    if (catalog === 'schema_absent') {
      await requireFreshPublic(sql);
      await sql`ROLLBACK`;
      began = false;
      checkAbort(signal);
      await sql`BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE`;
      began = true;
      await sql`SET LOCAL lock_timeout = '5s'`;
      await sql`SET LOCAL statement_timeout = '45s'`;
      await sql`SET LOCAL idle_in_transaction_session_timeout = '45s'`;
      await sql`SET LOCAL synchronous_commit = on`;
      await requireSession(sql, pid);
      if ((await inspectMigrationLedgerCatalog(sql)) !== 'schema_absent') refuse('STATE_REFUSED');
      await requireFreshPublic(sql);
      await apply(sql, journal, signal);
      status = 'migrated';
    } else if (catalog !== 'table_present') refuse('STATE_REFUSED');
    const proof = await baseline(sql, journal);
    await requireSession(sql, pid);
    await requireExclusiveSession(sql);
    checkAbort(signal);
    committing = true;
    if ((await sql`COMMIT`).command !== 'COMMIT') refuse('COMMIT_UNCERTAIN');
    committing = false;
    began = false;
    await requireSession(sql, pid);
    result = Object.freeze({
      status,
      journalCount: 121 as const,
      journalSha256: JOURNAL_SHA,
      ...proof,
    });
  } catch (error) {
    failure = committing ? new Error(PREFIX + 'COMMIT_UNCERTAIN') : redacted(error, signal);
  } finally {
    let cleanupFailed = false;
    if (began) {
      try {
        await sql`ROLLBACK`;
      } catch {
        cleanupFailed = true;
      }
    }
    if (locked) {
      try {
        const [release] = await sql<{ released: boolean; pid: number }[]>`
          SELECT pg_catalog.pg_advisory_unlock(673167055, -773281837) AS released,
            pg_catalog.pg_backend_pid()::int AS pid`;
        if (release?.released !== true || release.pid !== pid) refuse('CLEANUP_FAILED');
      } catch {
        cleanupFailed = true;
      }
    }
    if (cleanupFailed) {
      failure = new Error(PREFIX + (committing ? 'COMMIT_UNCERTAIN' : 'CLEANUP_FAILED'));
    }
  }
  if (failure) throw failure;
  return result!;
}
