import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DrizzleQueryError } from 'drizzle-orm';
import type postgres from 'postgres';
import { k1CatalogParameters, k1CatalogSql } from '../src/release-k1-catalog';
import { waitForLockWaiters } from './exchange-rates-lock.fixture';
import { runSequentially } from './in-order';
import { migrateJournalThrough } from './journal-prefix.support';
import { readBuiltFacts } from './journal-schema-parity.reader';
import { withScratchDatabase, type ScratchClient } from './pg/scratch-database';
import { provision, runtime } from './runtime-grants-fixture';
import { compareCodeUnits } from './runtime-grants.manifest';

const folder = fileURLToPath(new URL('../drizzle/', import.meta.url));
const shared = 'interdomestik_e2e_runtime';
const suffixed = () => shared + '_' + randomBytes(6).toString('hex');
const revisions = 'public.membership_prior_paid_list_revisions';

function policies(sql: ScratchClient) {
  return sql`SELECT polname, polcmd, polpermissive, polqual::text, polwithcheck::text,
    array_to_json(array(select pg_get_userbyid(id) from unnest(polroles) id order by pg_get_userbyid(id) collate "C")) as roles
    FROM pg_policy WHERE polrelid = ${revisions}::regclass
    AND polname IN ('wp18_revision_read','wp18_revision_approve') ORDER BY polname`;
}

async function fingerprint(tx: postgres.TransactionSql) {
  const [catalog] = await tx.unsafe<{ office: boolean; policies: string | null }[]>(k1CatalogSql, [
    ...k1CatalogParameters,
  ]);
  assert.equal(catalog?.office, true);
  return catalog.policies;
}

async function proveDrift(sql: ScratchClient, lookalike: string, role: string) {
  const good = await sql.begin(fingerprint);
  assert.ok(good);
  assert.match(good, /^[0-9a-f]{32}$/u);
  const pair = ['wp18_revision_read', 'wp18_revision_approve'];
  const alterations = (roles: string) =>
    pair.map(name => `ALTER POLICY ${name} ON ${revisions} TO ${roles}`).join('; ');
  const rollback = new Error('undo drift');
  const statements = [
    alterations('PUBLIC'),
    alterations('CURRENT_USER'),
    alterations(`CURRENT_USER, ${role}, ${lookalike}`),
    alterations(`CURRENT_USER, ${role}, interdomestik_office_billing_owner`),
    `ALTER POLICY wp18_revision_read ON ${revisions} TO CURRENT_USER`,
    `ALTER POLICY wp18_revision_read ON ${revisions} USING (false)`,
    `DROP POLICY wp18_revision_approve ON ${revisions}`,
    `REVOKE INSERT (revision) ON ${revisions} FROM ${role}`,
    `ALTER ROLE ${role} CREATEDB`,
  ];
  await runSequentially(statements, statement =>
    assert.rejects(
      sql.begin(async tx => {
        await tx.unsafe(statement);
        const actual = await fingerprint(tx);
        assert.notEqual(actual, good, statement);
        if (!statement.includes('USING (false)')) assert.equal(actual, null, statement);
        throw rollback;
      }),
      rollback
    )
  );
  const facts = await sql.begin(tx => readBuiltFacts(tx));
  const wp18 = [...facts].filter(([key]) => key.includes('"wp18_revision_'));
  assert.equal(wp18.length, 2);
  assert.ok(wp18.every(([, value]) => value.includes(' to ["wp18-validated"] ')));
  await assert.rejects(
    sql.begin(async tx => {
      await tx.unsafe(alterations('PUBLIC'));
      const altered = await readBuiltFacts(tx);
      for (const [key, value] of wp18) assert.notEqual(altered.get(key), value);
      throw rollback;
    }),
    rollback
  );
}

async function dropOwned(tx: postgres.TransactionSql, name: string) {
  await tx`SELECT pg_advisory_xact_lock(930802)`;
  await tx`DROP OWNED BY ${tx(name)}`;
}

async function assertAdvisoryWait(sql: ScratchClient, pid: number, phase: string) {
  const waiting = await sql`SELECT FROM pg_locks WHERE locktype = 'advisory'
    AND classid = 0 AND objid = 930802 AND objsubid = 1 AND NOT granted
    AND ${pid}::int = ANY(pg_blocking_pids(pid))`;
  assert.equal(waiting.length, 1, phase);
}

// Do not release the holder until PostgreSQL has actually observed a blocked peer.
async function contend(
  sql: ScratchClient,
  hold: (tx: postgres.TransactionSql) => Promise<void>,
  next: string,
  phase: 'reader' | 'provision' | 'cleanup'
) {
  let pending: Promise<unknown> | undefined;
  try {
    await sql.begin(async tx => {
      await hold(tx);
      const [{ pid }] = await tx`SELECT pg_backend_pid() AS pid`;
      pending = Promise.resolve(provision(sql, next));
      await Promise.race([
        waitForLockWaiters(sql, pid, 1),
        pending.then(() => assert.fail('provision finished before the blocking transaction')),
      ]);
      if (phase !== 'reader') await assertAdvisoryWait(sql, pid, phase);
    });
    await pending;
  } catch (error) {
    throw new Error(`${phase} before provision`, { cause: error });
  } finally {
    await Promise.allSettled([pending]);
  }
}

export async function proveOfficeRevisionAudience() {
  let e2e = shared;
  await withScratchDatabase(
    'office_audience',
    async sql => {
      const [old, late, other, lookalike] = [suffixed(), suffixed(), suffixed(), suffixed()];
      const created = new Set<string>();
      const create = async (name: string) => {
        await sql`CREATE ROLE ${sql(name)} NOLOGIN NOINHERIT NOSUPERUSER NOBYPASSRLS`;
        created.add(name);
        await sql`GRANT USAGE ON SCHEMA public TO ${sql(name)}`;
      };
      const drop = async (name: string) => {
        await sql.begin(tx => dropOwned(tx, name));
        await sql`DROP ROLE ${sql(name)}`;
        created.delete(name);
      };
      try {
        await migrateJournalThrough(sql, folder, '0126_k1_pilot_role_writer');
        await create(old);
        await provision(sql, old);
        await migrateJournalThrough(sql, folder, '0128_member_sign_in_fence');
        await create(e2e);
        await provision(sql, e2e);
        await create(lookalike);
        const before = await policies(sql);
        assert.equal(before.length, 2);
        const [{ owner }] = await sql`SELECT current_user AS owner`;
        const expectRoles = async (...roles: string[]) => {
          const expected = [owner, ...roles].sort(compareCodeUnits);
          assert.deepEqual(
            [...(await policies(sql))],
            before.map(row => ({ ...row, roles: expected }))
          );
        };
        const upgrade = () => migrateJournalThrough(sql, folder, '0129_office_registration');
        await sql`ALTER ROLE ${sql(e2e)} CREATEDB`;
        await assert.rejects(upgrade(), (error: unknown) => {
          const cause = error instanceof DrizzleQueryError ? error.cause : error;
          assert.ok(cause instanceof Error && 'code' in cause);
          assert.equal(cause.code, 'P0001');
          assert.equal(cause.message, 'Runtime grant target has unsafe role attributes');
          return true;
        });
        await sql`ALTER ROLE ${sql(e2e)} NOCREATEDB`;
        await upgrade();
        await expectRoles(e2e);
        const stable = await sql.begin(fingerprint);
        await proveDrift(sql, lookalike, e2e);
        await assert.rejects(provision(sql, e2e + '_BAD'), /Invalid runtime grant target/u);
        await sql`GRANT ${sql(lookalike)} TO ${sql(old)}`;
        await assert.rejects(provision(sql, old), /unsafe role membership/u);
        await sql`REVOKE ${sql(lookalike)} FROM ${sql(old)}`;
        await create(late);
        await create(other);
        await sql.begin(async holder => {
          await holder`SET LOCAL ROLE ${holder(e2e)}`;
          await holder`SELECT revision FROM public.membership_prior_paid_list_revisions LIMIT 0`;
          // Repeating the same target is compatible with a reader, but adding one needs DDL.
          await provision(sql, e2e);
          await assert.rejects(
            sql.begin(async tx => {
              await tx`SET LOCAL lock_timeout = '200ms'`;
              await provision(tx, late);
            }),
            { code: '55P03' }
          );
        });
        await expectRoles(e2e);
        const [rolledBack] = await sql`SELECT has_table_privilege(${late},
          'public.membership_import_receipts','INSERT') AS granted`;
        assert.equal(rolledBack.granted, false);
        await contend(
          sql,
          async tx => {
            await tx`SET LOCAL ROLE ${tx(e2e)}`;
            await tx`SELECT revision FROM public.membership_prior_paid_list_revisions LIMIT 0`;
          },
          late,
          'reader'
        );
        await expectRoles(e2e, late);
        await contend(
          sql,
          async tx => {
            await provision(tx, old);
            const [lock] = await tx`SELECT EXISTS (SELECT FROM pg_locks WHERE pid=pg_backend_pid()
          AND locktype='advisory' AND classid=0 AND objid=930802 AND granted) AS held`;
            assert.equal(lock.held, true);
          },
          other,
          'provision'
        );
        await expectRoles(e2e, old, late, other);
        assert.equal(await sql.begin(fingerprint), stable);
        await sql`ALTER ROLE ${sql(old)} SET statement_timeout='3s'`;
        await provision(sql, other);
        await expectRoles(e2e, late, other);
        await sql`ALTER ROLE ${sql(old)} RESET statement_timeout`;
        await contend(sql, tx => dropOwned(tx, late), old, 'cleanup');
        await sql`DROP ROLE ${sql(late)}`;
        created.delete(late);
        await expectRoles(e2e, other, old);
        await drop(other);
        await drop(old);
        await drop(e2e);
        await expectRoles();
        assert.equal(await sql.begin(fingerprint), stable);
        await create(late);
        await provision(sql, late);
        await expectRoles(late);
        await create(other);
        const dependencies = () => sql`SELECT FROM pg_shdepend
          WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database())
          AND classid = 'pg_policy'::regclass AND refclassid = 'pg_authid'::regclass
          AND refobjid = ${late}::regrole AND deptype = 'r'`;
        assert.equal((await dependencies()).length, 2);
        let cleanup: Promise<unknown> | undefined;
        try {
          await sql.begin(async tx => {
            // Pause at the provisioner's entry locks so cleanup queues before ALTER POLICY.
            await tx`SELECT pg_advisory_xact_lock(930802)`;
            await tx`LOCK TABLE public.membership_prior_paid_list_revisions IN ACCESS SHARE MODE`;
            const [{ pid }] = await tx`SELECT pg_backend_pid() AS pid`;
            cleanup = sql.begin(async contender => {
              await contender`SET LOCAL statement_timeout = '8s'`;
              await dropOwned(contender, late);
            });
            await Promise.race([
              waitForLockWaiters(sql, pid, 1),
              cleanup.then(() => assert.fail('cleanup finished before the provisioner')),
            ]);
            await assertAdvisoryWait(sql, pid, 'provision before cleanup');
            await provision(tx, other);
          });
          await cleanup;
        } catch (error) {
          throw new Error('provision before cleanup', { cause: error });
        } finally {
          await Promise.allSettled([cleanup]);
        }
        assert.equal((await dependencies()).length, 0);
        await sql`DROP ROLE ${sql(late)}`;
        created.delete(late);
        await expectRoles(other);
        assert.equal(await sql.begin(fingerprint), stable);
        await drop(other);
        await expectRoles();
      } finally {
        await runSequentially([...created], drop);
      }
    },
    {
      maxConnections: 4,
      beforeCreate: async admin => {
        // The restricted lane can already own the unsuffixed login. Never mutate it.
        if ((await admin`SELECT FROM pg_roles WHERE rolname = ${shared}`).length) e2e = suffixed();
        assert.equal(
          (await admin`SELECT FROM pg_roles WHERE rolname IN (${runtime},${e2e})`).length,
          0,
          'Runtime fixture requires an absent canonical role and a fresh E2E role'
        );
      },
    }
  );
}
