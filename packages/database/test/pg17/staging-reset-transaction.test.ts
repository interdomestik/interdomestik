import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { scratchServerMissing } from '../pg16/scratch-database';
import { withFreshPg17 } from './staging-fresh-release.fixture';
import { createResetFixtureRuntime } from './staging-reset-authority.fixture';
import {
  captureResetFixture,
  requireDisposableSession,
  runResetOnDisposableSession,
  verifyResetReadback,
} from './staging-reset-transaction.fixture';

test('disposable PG17 reset refuses drift and preserves platform state', async t => {
  const missing = scratchServerMissing('REQUIRE_STAGING_PG17_FRESH_RELEASE');
  if (missing) return t.skip(missing);

  await withFreshPg17(async (client, url) => {
    const sql = await client.reserve();
    try {
      const originalPid = await requireDisposableSession(sql);
      await sql`CREATE SCHEMA storage`;
      await sql`CREATE TABLE storage.objects (id int primary key)`;
      await sql`CREATE SCHEMA drizzle`;
      await sql`CREATE TABLE drizzle.reset_journal (id int primary key)`;
      await sql`CREATE TABLE public.reset_accounts (id int primary key, label text)`;
      await sql`CREATE TABLE public.reset_payments (
        id int primary key, account_id int REFERENCES public.reset_accounts(id))`;
      await sql`INSERT INTO public.reset_accounts VALUES (1,'synthetic fixture only')`;
      await sql`GRANT USAGE ON SCHEMA auth TO anon`;
      await sql`GRANT SELECT ON auth.users TO anon`;
      await sql`ALTER TABLE auth.users ENABLE ROW LEVEL SECURITY`;
      await sql`ALTER TABLE auth.users FORCE ROW LEVEL SECURITY`;
      await sql`CREATE POLICY invisible_users ON auth.users TO anon USING (false)`;
      await createResetFixtureRuntime(sql);

      const before = await captureResetFixture(sql);
      assert.equal(before.emptyManaged, true);
      assert.equal(before.roots, 3);
      assert.equal(before.runtimePresent, true);
      assert.equal(
        await runResetOnDisposableSession(sql, { ...before, catalog: '0'.repeat(64) }),
        'RESET_CATALOG_DRIFT'
      );
      assert.deepEqual(await captureResetFixture(sql), before);

      await sql`CREATE TABLE public.unlisted_object (id int)`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      assert.equal((await captureResetFixture(sql)).roots, 4);
      await sql`DROP TABLE public.unlisted_object`;
      assert.deepEqual(await captureResetFixture(sql), before);

      await sql`CREATE FUNCTION public.unlisted_routine() RETURNS int LANGUAGE sql AS 'SELECT 1'`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`DROP FUNCTION public.unlisted_routine()`;
      await sql`CREATE COLLATION public.unclassified_collation FROM pg_catalog."C"`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`DROP COLLATION public.unclassified_collation`;
      await sql`ALTER TABLE public.reset_accounts ADD CONSTRAINT unlisted_check CHECK (id > 0)`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`ALTER TABLE public.reset_accounts DROP CONSTRAINT unlisted_check`;
      await sql`GRANT interdomestik_reset_fixture_runtime TO anon`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`REVOKE interdomestik_reset_fixture_runtime FROM anon`;
      assert.deepEqual(await captureResetFixture(sql), before);

      await withDisposableClient(
        url.toString(),
        { applicationName: 'reset_fixture_peer' },
        async peer => {
          await peer`SELECT 1`;
          assert.equal((await captureResetFixture(sql)).isolated, false);
          assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
        }
      );
      assert.deepEqual(await captureResetFixture(sql), before);

      await sql`INSERT INTO storage.objects VALUES (1)`;
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`DELETE FROM storage.objects WHERE id=1`;
      assert.deepEqual(await captureResetFixture(sql), before);

      await sql`INSERT INTO auth.users VALUES ('00000000-0000-4000-8000-000000000001')`;
      await sql`SET ROLE anon`;
      try {
        const [masked] = await sql`SELECT count(*)::int AS total FROM auth.users`;
        assert.equal(masked.total, 0);
        await assert.rejects(() => runResetOnDisposableSession(sql, before), {
          message: 'RESET_DISPOSABLE_SESSION_REFUSED',
        });
      } finally {
        await sql`RESET ROLE`;
      }
      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_CATALOG_DRIFT');
      await sql`DELETE FROM auth.users`;
      assert.deepEqual(await captureResetFixture(sql), before);

      assert.equal(
        await runResetOnDisposableSession(sql, before, 'before-commit'),
        'RESET_EXECUTION_ROLLED_BACK'
      );
      assert.deepEqual(await captureResetFixture(sql), before);
      assert.deepEqual(
        await sql`SELECT id,label FROM public.reset_accounts`.then(rows => [...rows]),
        [{ id: 1, label: 'synthetic fixture only' }]
      );

      assert.equal(
        await runResetOnDisposableSession(sql, before, 'commit-response'),
        'RESET_RECONCILE_REQUIRED'
      );
      assert.equal(await verifyResetReadback(sql, originalPid, before), false);
      await withDisposableClient(
        url.toString(),
        { applicationName: 'reset_fixture_reconcile' },
        async reader => {
          const readSession = await reader.reserve();
          try {
            await readSession`BEGIN READ ONLY`;
            assert.equal(await verifyResetReadback(readSession, originalPid, before), true);
          } finally {
            await readSession`ROLLBACK`;
            readSession.release();
          }
        }
      );
    } finally {
      sql.release();
    }
  });
});
