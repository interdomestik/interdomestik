import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import type { TestContext } from 'node:test';
import { pathToFileURL } from 'node:url';

import { assertDisposableUrl } from '../src/disposable-client';
import {
  cleanup,
  migrateLegalAcceptanceFixture,
  withAcceptanceRuntime,
} from './legal-acceptance-command.test-support';
import {
  scratchServerMissing,
  withScratchDatabase,
  type ScratchClient,
} from './pg/scratch-database';
import { injectClients, resetClients } from './pool-proof.fixture';

const runtime = 'interdomestik_runtime_rls';

type Phase = (admin: ScratchClient, scratchUrl: URL) => Promise<void>;

/** Resolves a workspace export as the application installs it. */
export function importApplicationExport(name: string) {
  const webRequire = createRequire(new URL('../../../apps/web/package.json', import.meta.url));
  return import(pathToFileURL(webRequire.resolve(name)).href);
}

/**
 * Runs the application's production transaction code against a migrated scratch database, under a
 * login that only holds the restricted runtime role. `prepare` runs as the scratch owner first.
 */
export async function withLegalAcceptanceApplication(
  t: TestContext,
  name: string,
  {
    prepare,
    seedHistoricalAttempts,
    run,
  }: Readonly<{
    prepare?: Phase;
    seedHistoricalAttempts?: Phase;
    run: Phase;
  }>
) {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase(name, async admin => {
    const createdRuntime =
      (await admin`select 1 from pg_roles where rolname = ${runtime}`).length === 0;
    const cleanupExisted =
      (await admin`select 1 from pg_roles where rolname = ${cleanup}`).length > 0;
    const priorRole = process.env.DB_RLS_ROLE;
    const priorRlsUrl = process.env.DATABASE_URL_RLS;
    const originalUrl = process.env.DATABASE_URL!;
    const [database] = await admin<{ name: string }[]>`select current_database() as name`;
    const scratchUrl = new URL(originalUrl);
    scratchUrl.pathname = `/${database.name}`;
    assertDisposableUrl(scratchUrl.toString());

    // The application's production transaction code uses the real guarded scratch client.
    // Only connection selection is supplied by the test.
    const clients = globalThis as typeof globalThis & {
      queryClientAdmin?: ScratchClient;
      queryClientRls?: ScratchClient;
    };
    assert.equal(clients.queryClientAdmin, undefined);
    assert.equal(clients.queryClientRls, undefined);

    process.env.DB_RLS_ROLE = runtime;
    process.env.DATABASE_URL = scratchUrl.toString();

    try {
      if (createdRuntime)
        await admin`create role interdomestik_runtime_rls nologin nosuperuser nobypassrls`;
      await migrateLegalAcceptanceFixture(
        admin,
        seedHistoricalAttempts && (() => seedHistoricalAttempts(admin, scratchUrl))
      );
      await admin`grant usage on schema public to interdomestik_runtime_rls`;
      await prepare?.(admin, scratchUrl);
      await withAcceptanceRuntime(admin, scratchUrl, async (client, url) => {
        process.env.DATABASE_URL_RLS = url;
        injectClients(
          admin,
          client,
          decodeURIComponent(new URL(url).username),
          decodeURIComponent(new URL(url).pathname.slice(1))
        );
        await run(admin, scratchUrl);
      });
    } finally {
      await resetClients();
      process.env.DATABASE_URL = originalUrl;
      if (priorRlsUrl === undefined) delete process.env.DATABASE_URL_RLS;
      else process.env.DATABASE_URL_RLS = priorRlsUrl;
      if (priorRole === undefined) delete process.env.DB_RLS_ROLE;
      else process.env.DB_RLS_ROLE = priorRole;
      if (!cleanupExisted) await admin`drop role if exists interdomestik_seed_cleanup`;
      if (createdRuntime) {
        await admin`drop owned by interdomestik_runtime_rls`;
        await admin`drop role interdomestik_runtime_rls`;
      }
    }
  });
}
