import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { bootstrapMigrationLedger } from './migration-execution-bootstrap';
import type { MigrationExecutionSql } from './migration-execution-contracts';
import { inspectMigrationLedgerCatalog, type LedgerOwner } from './migration-ledger-catalog';
import { sha256, type readReleaseJournal } from './release-migration-journal';
import { assertTransactionalMigration } from './release-migration-sql';
import { verifiedReleaseLedger } from './release-journal-ledger';
import {
  classifyJournalBaseline,
  classifyReadOnlyJournalBaseline,
} from './seed-first-build/classify';
import { readFirstBuildSchema } from './seed-first-build/fingerprint';
import type { SeedTransaction } from './seed-first-build';
import {
  refuse,
  requireEmptyPlatformData,
  requireExclusiveSession,
  requireFreshPublic,
} from './staging-pg17-fresh-catalog';

export type Pg17FreshJournal = ReturnType<typeof readReleaseJournal>;
type Status = 'migrated' | 'already-verified';
const JOURNAL_SHA = 'e0f70adf86fa693bd9cae37f57c4d2f82611b03199557668bfc0e11bbeaca4ae';
const LEDGER_SHA = '3688c51ae307c8b95c33be421461e210db3da326cfa74fca7eabb803a5c8d624';
const REGISTRY_SHA = 'f0138437180375365479dac9a7af701dc3b3281e72773eda2b6c93c768b8adca';
const HEAD = '0128_member_sign_in_fence';
const expectedCounts = { journalCount: 129, forceFacts: 67 } as const;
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

function checkAbort(signal: AbortSignal) {
  if (signal.aborted) refuse('ABORTED');
}

function journalPinsMatch(journal: Pg17FreshJournal) {
  return (
    journal.journalSha256 === JOURNAL_SHA &&
    journal.registrySha256 === REGISTRY_SHA &&
    journal.ledgerSha256 === LEDGER_SHA &&
    sha256(JSON.stringify(journal.entries)) === LEDGER_SHA &&
    journal.entries.length === expectedCounts.journalCount &&
    journal.migrations.length === expectedCounts.journalCount &&
    journal.entries.at(-1)?.tag === HEAD
  );
}

export function validatePg17FreshJournal(journal: Pg17FreshJournal) {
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
  if (state?.pid !== pid) refuse('SESSION_CHANGED');
  if (state.version !== 170012) refuse('VERSION_REFUSED');
  if (!state.origin || !state.primary || !state.login) refuse('STATE_REFUSED');
}

export async function verifyPg17FreshJournal(
  sql: MigrationExecutionSql,
  journal: Pg17FreshJournal,
  requireHostedPlatform: boolean,
  owner?: LedgerOwner
) {
  if (owner) validatePg17FreshJournal(journal);
  const [runtime] = await sql<{ present: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles WHERE rolname='interdomestik_runtime_rls'
    ) AS present`;
  if (runtime?.present !== false) refuse('STATE_REFUSED');
  await sql`SET LOCAL search_path = public`;
  // Fingerprints use the default interval style, but provenance switches the session to iso_8601.
  await sql`SET LOCAL IntervalStyle = 'postgres'`;
  const ledger = await verifiedReleaseLedger(sql, journal.migrations, owner).catch(() =>
    refuse('BASELINE_REFUSED')
  );
  if (ledger.length !== expectedCounts.journalCount) refuse('BASELINE_REFUSED');
  // A reserved postgres.js handle intentionally has no pool options or transaction factory.
  // The classifier only needs execute, compiled by the same Drizzle PostgreSQL dialect.
  const dialect = new PgDialect();
  const tx = {
    execute(query: SQL) {
      const compiled = dialect.sqlToQuery(query);
      return sql.unsafe(compiled.sql, compiled.params as Parameters<typeof sql.unsafe>[1]);
    },
  } as unknown as SeedTransaction;
  const baseline = owner
    ? await classifyReadOnlyJournalBaseline(tx, owner)
    : await classifyJournalBaseline(tx);
  if (!baseline.baseline) {
    if (baseline.sqlState) {
      throw new Error(PREFIX + 'BASELINE_REFUSED', { cause: { sqlState: baseline.sqlState } });
    }
    refuse('BASELINE_REFUSED');
  }
  const schema = await readFirstBuildSchema(tx);
  const [force] = await sql<{ count: number }[]>`
    SELECT count(*)::int AS count FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname='public' AND c.relkind IN ('r','p') AND c.relforcerowsecurity`;
  if (schema.major !== 17 || force?.count !== expectedCounts.forceFacts) refuse('BASELINE_REFUSED');
  await requireEmptyPlatformData(sql, requireHostedPlatform);
  return { schemaFingerprint: schema.fingerprint, forceFacts: expectedCounts.forceFacts };
}

async function applyMigration(
  sql: MigrationExecutionSql,
  migration: Pg17FreshJournal['migrations'][number],
  signal: AbortSignal
) {
  await migration.sql.reduce(async (previous, statement) => {
    await previous;
    checkAbort(signal);
    await sql.unsafe(statement);
    if (/^\s*RESET\s+statement_timeout\s*;\s*$/iu.test(statement))
      await sql`SET LOCAL statement_timeout = '45s'`;
  }, Promise.resolve());
  await sql`INSERT INTO drizzle.__drizzle_migrations (hash, created_at)
    VALUES (${migration.hash}, ${migration.folderMillis})`;
}

async function apply(
  sql: MigrationExecutionSql,
  journal: Pg17FreshJournal,
  signal: AbortSignal,
  afterEntry?: (count: number) => void | Promise<void>
) {
  await bootstrapMigrationLedger(sql, 'schema_absent');
  await sql`SET LOCAL search_path = public, extensions, pg_temp`;
  // Each journal entry must finish on the reserved session before the next starts.
  await journal.migrations.reduce(async (previous, migration, index) => {
    await previous;
    await applyMigration(sql, migration, signal);
    await afterEntry?.(index + 1);
  }, Promise.resolve());
}

// The caller owns the reserved session, advisory lock, timeouts and transaction.
export async function replayPg17FreshJournal(
  sql: MigrationExecutionSql,
  journal: Pg17FreshJournal,
  signal: AbortSignal,
  requireHostedPlatform: boolean,
  afterEntry?: (count: number) => void | Promise<void>
) {
  validatePg17FreshJournal(journal);
  if ((await inspectMigrationLedgerCatalog(sql)) !== 'schema_absent') refuse('STATE_REFUSED');
  await requireFreshPublic(sql, requireHostedPlatform);
  await apply(sql, journal, signal, afterEntry);
  return verifyPg17FreshJournal(sql, journal, requireHostedPlatform);
}

async function cleanup(sql: MigrationExecutionSql, began: boolean, locked: boolean, pid: number) {
  let failed = false;
  if (began) {
    try {
      await sql`ROLLBACK`;
    } catch {
      failed = true;
    }
  }
  if (locked) {
    try {
      const [release] = await sql<{ released: boolean; pid: number }[]>`
        SELECT pg_catalog.pg_advisory_unlock(673167055, -773281837) AS released,
          pg_catalog.pg_backend_pid()::int AS pid`;
      if (release?.released !== true || release.pid !== pid) refuse('CLEANUP_FAILED');
    } catch {
      failed = true;
    }
  }
  return failed;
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
  journal: Pg17FreshJournal,
  signal: AbortSignal,
  requireHostedPlatform = false
) {
  let locked = false;
  let began = false;
  let committing = false;
  let pid = 0;
  let failure: Error | undefined;
  let result;
  try {
    checkAbort(signal);
    validatePg17FreshJournal(journal);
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
    let proof;
    if (catalog === 'schema_absent') {
      await requireFreshPublic(sql, requireHostedPlatform);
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
      proof = await replayPg17FreshJournal(sql, journal, signal, requireHostedPlatform);
      status = 'migrated';
    } else {
      if (catalog !== 'table_present') refuse('STATE_REFUSED');
      proof = await verifyPg17FreshJournal(sql, journal, requireHostedPlatform);
    }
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
      journalCount: expectedCounts.journalCount,
      journalSha256: JOURNAL_SHA,
      ...proof,
    });
  } catch (error) {
    failure = committing ? new Error(PREFIX + 'COMMIT_UNCERTAIN') : redacted(error, signal);
  } finally {
    if (await cleanup(sql, began, locked, pid)) {
      failure = new Error(PREFIX + (committing ? 'COMMIT_UNCERTAIN' : 'CLEANUP_FAILED'));
    }
  }
  if (failure) throw failure;
  return result!;
}
