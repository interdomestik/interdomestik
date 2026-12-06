import assert from 'node:assert/strict';
import test from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import { scratchServerMissing } from '../pg16/scratch-database';
import { withFreshPg17 } from './staging-fresh-release.fixture';
import {
  captureResetFixture,
  requireDisposableSession,
  runResetOnDisposableSession,
} from './staging-reset-transaction.fixture';

test('disposable PG17 reset refuses drift and preserves platform state', async t => {
  const missing = scratchServerMissing('REQUIRE_STAGING_PG17_FRESH_RELEASE');
  if (missing) return t.skip(missing);

  await withFreshPg17(async (client, url) => {
    const sql = await client.reserve();
    try {
      await requireDisposableSession(sql);
      await sql`CREATE SCHEMA storage`;
      await sql`CREATE TABLE storage.objects (id int primary key)`;
      await sql`CREATE SCHEMA drizzle`;
      await sql`CREATE TABLE drizzle.reset_journal (id int primary key)`;
      await sql`CREATE TABLE public.reset_accounts (id int primary key, label text)`;
      await sql`CREATE TABLE public.reset_payments (
        id int primary key, account_id int REFERENCES public.reset_accounts(id))`;
      await sql`INSERT INTO public.reset_accounts VALUES (1,'synthetic fixture only')`;

      const before = await captureResetFixture(sql);
      assert.equal(before.emptyManaged, true);
      assert.equal(before.roots, 3);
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

      assert.equal(
        await runResetOnDisposableSession(sql, before, true),
        'RESET_EXECUTION_ROLLED_BACK'
      );
      assert.deepEqual(await captureResetFixture(sql), before);
      assert.deepEqual(
        await sql`SELECT id,label FROM public.reset_accounts`.then(rows => [...rows]),
        [{ id: 1, label: 'synthetic fixture only' }]
      );

      assert.equal(await runResetOnDisposableSession(sql, before), 'RESET_VERIFIED');
      const after = await captureResetFixture(sql);
      assert.equal(after.platform, before.platform);
      assert.equal(after.roots, 0);
      assert.equal(after.emptyManaged, true);
    } finally {
      sql.release();
    }
  });
});
