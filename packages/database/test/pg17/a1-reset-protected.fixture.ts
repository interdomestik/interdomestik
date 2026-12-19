import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import { inspectMigrationLedgerCatalog } from '../../src/migration-ledger-catalog';
import { verifiedReleaseLedger } from '../../src/release-journal-ledger';
import type { SeedTransaction } from '../../src/seed-first-build';
import { firstBuildBaseline } from '../../src/seed-first-build/baseline';
import {
  classifyReadOnlyJournalBaseline,
  readPinnedRows,
} from '../../src/seed-first-build/classify';
import { readResetClosure } from '../../src/staging-pg17-reset/closure';
import { readResetRoots } from '../../src/staging-pg17-reset/inventory';
import type { MigrationExecutionSql as Session } from '../../src/migration-execution-contracts';
import { sha256 } from '../../src/release-migration-journal';
import {
  boundResetTransaction,
  requireScratchSession,
  withProtectedResetSession,
} from '../../src/staging-pg17-reset/session';
import { resetInTransaction, type ProtectedReset } from '../../src/staging-pg17-reset/transaction';
import { withA1Fixture, onSession } from './a1-reset-disposable.fixture';

export async function withProtectedFixture(
  work: (fixture: Awaited<ReturnType<typeof prepare>>) => Promise<void>
) {
  await withA1Fixture(async fixture => await work(await prepare(fixture)));
}

type Fixture = Parameters<Parameters<typeof withA1Fixture>[0]>[0];
const reader = 'a1_independent_reader';

async function prepare(fixture: Fixture) {
  const { maintenance, connect, request } = fixture;
  const url = new URL(request().url);
  const password = url.password;
  const database = url.pathname.slice(1);
  assert.match(password, /^[0-9a-f]{48}$/u);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(database, /^interdomestik_a1_pg17_[a-f0-9]{12}$/u);
  const ca = readFileSync(process.env.A1_PG17_TLS_CA ?? '', 'utf8');

  const readerPassword = randomBytes(24).toString('hex');
  await maintenance.unsafe(
    `CREATE ROLE ${reader} LOGIN NOINHERIT BYPASSRLS PASSWORD '${readerPassword}'`
  );
  await maintenance`CREATE ROLE a1_wrong_owner NOLOGIN`;
  await maintenance`GRANT pg_read_all_stats, pg_read_all_data TO ${maintenance(reader)}
    WITH SET FALSE, INHERIT TRUE, ADMIN FALSE`;
  async function grantControlRead(role: string) {
    await maintenance`GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system(),
      pg_catalog.pg_control_checkpoint() TO ${maintenance(role)}`;
  }
  await grantControlRead('postgres');
  await grantControlRead(reader);
  await connect(async sql => {
    await sql`REVOKE TEMPORARY ON DATABASE ${sql(database)} FROM PUBLIC`;
  });

  const [cluster] = await maintenance<{ systemIdentifier: string; timeline: number }[]>`
    SELECT system_identifier::text AS "systemIdentifier",
      (SELECT timeline_id FROM pg_catalog.pg_control_checkpoint()) AS timeline
    FROM pg_catalog.pg_control_system()`;
  const roles = await maintenance<{ name: string; oid: string }[]>`
    SELECT rolname::text AS name,oid::text FROM pg_catalog.pg_roles
    WHERE rolname IN ('postgres', ${reader})`;
  const executorRole = roles.find(role => role.name === 'postgres');
  const readerRole = roles.find(role => role.name === reader);
  assert.ok(executorRole && readerRole);
  const journal = request().journal;
  const evidence = await fixture.snapshot();
  const grantDefinitionSha256 = await connect(client =>
    onSession(client, async sql => {
      const approved = { ...fixture.approval, evidence, database };
      const pid = await requireScratchSession(sql, approved);
      await sql`BEGIN`;
      try {
        await boundResetTransaction(sql);
        await resetInTransaction(sql, request(), approved, () =>
          requireScratchSession(sql, approved, pid)
        );
        await sql`SET LOCAL search_path = pg_catalog`;
        const [definition] = await sql<{ body: string }[]>`
        SELECT pg_catalog.pg_get_functiondef(
          'public.interdomestik_apply_runtime_grants(name)'::regprocedure) AS body`;
        return sha256(definition.body);
      } finally {
        await sql`ROLLBACK`;
      }
    })
  );
  const input = () => ({
    target: {
      ...cluster,
      database,
      databaseOid: fixture.approval.databaseOid,
      executor: executorRole,
      reader: readerRole,
    },
    journal,
    evidence,
    ledgerCount: fixture.approval.ledgerCount,
    markerState: 'absent' as const,
    markerSha256: sha256('fixture-marker'),
    grantDefinitionSha256,
    deadline: Date.now() + 240000,
    provenanceKey: request().provenanceKey,
    signal: new AbortController().signal,
  });

  function tls<T>(mode: 'reader' | 'executor' | 'admin', work: (sql: Session) => Promise<T>) {
    return withProtectedResetSession(
      {
        database,
        host: url.hostname,
        port: Number(url.port),
        username: { reader, executor: 'postgres', admin: 'a1_fixture_admin' }[mode],
        password: mode === 'reader' ? readerPassword : password,
        ca,
      },
      postgres,
      work
    );
  }

  return { ...fixture, reader, input, tls };
}

export function loseCommitResponse(sql: Session, sent: () => void): Session {
  return new Proxy(sql, {
    apply(target, receiver, args) {
      const result = Reflect.apply(target, receiver, args);
      if (Array.isArray(args[0]) && args[0].join('') === 'COMMIT') {
        sent();
        return Promise.resolve(result).then(() => {
          throw new Error('commit response lost');
        });
      }
      return result;
    },
  });
}

function seedTransaction(sql: Session): SeedTransaction {
  const dialect = new PgDialect();
  return {
    execute(query: SQL) {
      const compiled = dialect.sqlToQuery(query);
      return sql.unsafe(compiled.sql, compiled.params as Parameters<typeof sql.unsafe>[1]);
    },
  } as unknown as SeedTransaction;
}

export async function assertPinnedArrayDecoding(tls: Awaited<ReturnType<typeof prepare>>['tls']) {
  async function checkMode(mode: 'executor' | 'reader') {
    await tls(mode, async sql => {
      const tx = seedTransaction(sql);
      const { tables } = firstBuildBaseline;
      const tenants = await readPinnedRows(tx, 'tenants', tables.tenants);
      const books = await readPinnedRows(tx, 'exchange_rate_books', tables.exchange_rate_books);
      assert.ok(tenants.length > 0 && books.length > 0);
      for (const { times, ids } of tenants) {
        assert.ok(Array.isArray(times), `${mode}: timestamps must decode to an array`);
        assert.equal(times.length, 2);
        assert.ok(
          times.every(time => typeof time === 'string' && Number.isFinite(Date.parse(time)))
        );
        assert.deepEqual(ids, []);
      }
      for (const { times, ids } of books) {
        assert.deepEqual(times, []);
        assert.ok(Array.isArray(ids), `${mode}: UUIDs must decode to an array`);
        assert.equal(ids.length, 1);
        assert.match(ids[0] ?? '', /^[0-9a-f-]{36}$/u);
      }
    });
  }
  await checkMode('executor');
  await checkMode('reader');
}

export async function assertIndependentLedgerOwners(
  tls: Awaited<ReturnType<typeof prepare>>['tls'],
  input: ProtectedReset,
  reader: string
) {
  const { journal, target } = input;
  async function probe(healthy: boolean) {
    await tls('reader', async sql => {
      await sql`BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY`;
      try {
        const tx = seedTransaction(sql);
        await sql`SET LOCAL IntervalStyle = 'postgres'`;
        if (healthy) {
          assert.equal(
            (await verifiedReleaseLedger(sql, journal.migrations, target.executor)).length,
            127
          );
          assert.deepEqual(await classifyReadOnlyJournalBaseline(tx, target.executor), {
            baseline: true,
          });
          const [bankAccounts] = await sql<{ present: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM public.membership_bank_accounts) AS present`;
          assert.equal(bankAccounts?.present, false);
        } else {
          await assert.rejects(
            verifiedReleaseLedger(sql, journal.migrations, target.executor),
            /MIGRATION_LEDGER_OWNER_REJECTED/u
          );
          assert.deepEqual(await classifyReadOnlyJournalBaseline(tx, target.executor), {
            baseline: false,
            reason: 'ledger-not-full-journal',
          });
        }
      } finally {
        await sql`ROLLBACK`;
      }
    });
  }
  await probe(true);
  await tls('admin', sql => sql`ALTER SCHEMA drizzle OWNER TO a1_wrong_owner`);
  await probe(false);
  await tls('admin', sql => sql`ALTER SCHEMA drizzle OWNER TO postgres`);
  await tls('admin', sql => sql`ALTER TABLE drizzle.__drizzle_migrations OWNER TO ${sql(reader)}`);
  await probe(false);
  await tls('admin', sql => sql`ALTER TABLE drizzle.__drizzle_migrations OWNER TO postgres`);
  await tls('admin', async sql => {
    await sql`ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNED BY NONE`;
    await sql`ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNER TO a1_wrong_owner`;
  });
  try {
    await probe(false);
    await tls('reader', async sql => {
      await assert.rejects(
        inspectMigrationLedgerCatalog(sql, target.executor),
        /MIGRATION_LEDGER_OWNER_REJECTED/u
      );
      await assert.rejects(
        readResetRoots(sql).then(roots => readResetClosure(sql, roots, target.executor)),
        /MIGRATION_LEDGER_OWNER_REJECTED/u
      );
    });
  } finally {
    await tls('admin', async sql => {
      await sql`ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNER TO postgres`;
      await sql`ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNED BY drizzle.__drizzle_migrations.id`;
    });
  }
}
