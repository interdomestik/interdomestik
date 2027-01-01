import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { withPreflightedPg17AdminConnection } from '../../src/admin-connection-preflight';
import { withDisposableClient } from '../../src/disposable-client';
import { verifiedReleaseLedger } from '../../src/release-journal-ledger';
import { readReleaseJournal } from '../../src/release-migration-journal';
import { RELEASE_PROOF_POSTGRES_VERSION } from '../../src/release-postgres-version';
import * as schema from '../../src/schema';
import { classifyJournalBaseline } from '../../src/seed-first-build/classify';
import { wp08OwnerRole } from '../../src/release-wp08-owner-pins';
import { runPg17FreshReleaseOnSession } from '../../src/staging-pg17-fresh-release';
import { runSequentially } from '../in-order';
import { withScratchDatabase, type ScratchClient } from '../pg/scratch-database';
import { checkSeedScratchRoles } from '../pg/seed-golden-first-build-role-preflight';

export const folder = fileURLToPath(new URL('../../drizzle/', import.meta.url));
export const journal = () =>
  readReleaseJournal(folder, `${folder}contract-phases.json`, {
    candidateRoot: folder,
    policyRoot: folder,
  });
export const runtime = 'interdomestik_runtime_rls';
export const secret = 'synthetic-private-canary-never-returned';
export const lock = [673167055, -773281837] as const;
export const expectedFingerprint =
  '585680ff2ce246762b9d192e006e7650b5f738e76014ce09d5a2a834d8ae16bf';

export async function withFreshPg17(work: (client: ScratchClient, url: URL) => Promise<void>) {
  const maintenanceUrl = process.env.DATABASE_URL ?? '';
  await withDisposableClient(
    maintenanceUrl,
    { applicationName: 'staging_pg17_test_roles' },
    async admin => {
      const [version] = await admin`show server_version_num`;
      assert.equal(
        version.server_version_num,
        String(RELEASE_PROOF_POSTGRES_VERSION),
        'integration fixture requires exact PG17.12'
      );
      const roles = [
        runtime,
        wp08OwnerRole,
        'interdomestik_k1_role_owner',
        'interdomestik_k1_role_call',
        'interdomestik_k1_roster_call',
        'interdomestik_k1_approval',
        'interdomestik_office_billing_owner',
        'interdomestik_office_call',
        'interdomestik_office_scope_issuer',
        'interdomestik_privacy_owner',
        'interdomestik_privacy_lookup',
        'interdomestik_privacy_operator',
        'interdomestik_privacy_approver',
      ];
      const before = await admin`select oid from pg_roles where rolname in ${admin(roles)}`;
      assert.equal(before.length, 0, 'refuse a cluster with pre-existing fixture roles');
      try {
        await withScratchDatabase(
          'interdomestik_admin_config_pg17',
          async (client, _maintenance, url) => {
            // Match the canonical PG17 seed fixture; use the protected-wrapper database prefix.
            await client`create schema auth`;
            await client`create table auth.users (id uuid primary key)`;
            await client`create schema extensions`;
            await client`create extension btree_gist with schema extensions`;
            await client`grant usage on schema public to anon, authenticated, service_role`;
            const writer = decodeURIComponent(url.username);
            await client`grant usage on schema auth, extensions to ${client(writer)}`;
            await client`grant select on auth.users to ${client(writer)}`;
            await client`alter default privileges for role ${client(writer)} in schema public grant all on tables to anon, authenticated, service_role`;
            await client`alter default privileges for role ${client(writer)} in schema public grant all on sequences to anon, authenticated, service_role`;
            await client`alter role ${client(writer)} in database ${client(url.pathname.slice(1))} set search_path = "$user", public, extensions`;
            await client.end();
            await withDisposableClient(
              url.toString(),
              { applicationName: 'staging_pg17_fixture' },
              next => work(next, url)
            );
          },
          {
            loopbackOnly: true,
            beforeCreate: async admin => {
              assert.equal(await checkSeedScratchRoles(admin), true);
            },
          }
        );
      } finally {
        // withScratchDatabase has already dropped its owned database and closed its clients.
        // These roles were absent on admission and can only have been made by this test.
        await runSequentially(roles, async role => {
          await admin`drop role if exists ${admin(role)}`;
        });
      }
    }
  );
}

export function authority(url: URL) {
  const hash = (value: string) => createHash('sha256').update(value).digest('hex');
  const receipt = {
    environmentClass: 'local_scratch' as const,
    endpointSha256: hash(`${url.hostname}:${url.port}`),
    caSha256: hash(''),
    expectedRolsuper: true,
    expectedRolbypassrls: true,
  };
  return { ...receipt, receiptSha256: hash(JSON.stringify(receipt)) };
}

export const environment = (url: URL) => ({
  DATABASE_URL: url.toString(),
  NODE_ENV: 'test',
  ADMIN_DB_LOCAL_SCRATCH: '1',
});

export async function protectedRun(url: URL) {
  let applied: Awaited<ReturnType<typeof runPg17FreshReleaseOnSession>> | undefined;
  let coreFailure: unknown;
  const result = await withPreflightedPg17AdminConnection(
    environment(url),
    Date.now(),
    new AbortController().signal,
    authority(url),
    async (session, signal) => {
      try {
        applied = await runPg17FreshReleaseOnSession(session, journal(), signal);
      } catch (error) {
        coreFailure = error;
        throw error;
      }
    }
  );
  if (coreFailure) throw coreFailure;
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.ok(applied, 'the protected operation must execute');
  return applied;
}

export async function run(
  client: ScratchClient,
  selected = journal(),
  signal = new AbortController().signal,
  requireHostedPlatform = false
) {
  const session = await client.reserve();
  try {
    return await runPg17FreshReleaseOnSession(session, selected, signal, requireHostedPlatform);
  } finally {
    session.release();
  }
}

export async function state(client: ScratchClient) {
  const relations = await client`
    select n.nspname, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity
    from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('public','drizzle') and c.relkind in ('r','p','v','S')
    order by n.nspname,c.relname`;
  const rows: { schema: string; table: string; count: number }[] = [];
  await relations.reduce(async (previous, relation) => {
    await previous;
    if (relation.relkind === 'r' || relation.relkind === 'p') {
      const [row] =
        await client`select count(*)::int as count from ${client(relation.nspname)}.${client(relation.relname)}`;
      rows.push({ schema: relation.nspname, table: relation.relname, count: row.count });
    }
  }, Promise.resolve());
  const roles =
    await client`select rolname,rolsuper,rolbypassrls,rolcreaterole,rolcreatedb,rolreplication
    from pg_roles where rolname=${runtime}`;
  return { relations: [...relations], rows, roles: [...roles] };
}

export async function refusal(action: () => Promise<unknown>, code: string) {
  await assert.rejects(action, error => {
    assert.ok(error instanceof Error);
    assert.equal(error.message, code);
    assert.equal(Object.hasOwn(error, 'cause'), false, 'no raw database error cause may escape');
    assert.equal(JSON.stringify(error).includes(secret), false);
    assert.equal(String(error).includes(secret), false);
    return true;
  });
}

export async function readVerifiedLedger(
  client: ScratchClient,
  migrations: ReturnType<typeof journal>['migrations']
) {
  const connection = await client.reserve();
  try {
    return await verifiedReleaseLedger(connection, migrations);
  } finally {
    connection.release();
  }
}

export function checkJournalBaseline(client: ScratchClient) {
  return drizzle(client, { schema }).transaction(tx => classifyJournalBaseline(tx));
}
