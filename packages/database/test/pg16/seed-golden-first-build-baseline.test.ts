import assert from 'node:assert/strict';
import test from 'node:test';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import { withDisposableClient } from '../../src/disposable-client';
import * as schema from '../../src/schema';
import {
  readFirstBuildRelationInventory,
  readFirstBuildSchema,
  readPinnedRows,
} from '../../src/seed-first-build';
import { firstBuildBaseline as baseline } from '../../src/seed-first-build/baseline';
import { withScratchDatabase, type ScratchClient } from './scratch-database';
import {
  approvedBaseline,
  assertOutput,
  observedBlock,
  readReceipt,
  readUsers,
  seedScratchSkipReason,
  setShadowPath,
  startChild,
  testTimeout,
  withFullJournal,
  withObserver,
} from './seed-golden-first-build.fixture';

test('the seed child can initialize the guarded writer before connecting', async () => {
  const url = new URL('postgres://fixture@127.0.0.1:1/seed_b2_child_test');
  const source = `
    const { importSeedDatabase, exitSeed } = ((m) => m.default ?? m)(await import('./src/seed-target-guard.ts'));
    await importSeedDatabase();
    console.log('SEED_CHILD_WRITER_INITIALIZED');
    await exitSeed(0);
  `;
  assertOutput(await startChild(url, { source }).done, 0, 'SEED_CHILD_WRITER_INITIALIZED');
});

test(
  'disposable no-reset golden refuses shadowed tenants and counters without writing',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withScratchDatabase(
      'seed_b2_shadow',
      async (client, _admin, url) => {
        // An anomalous database with the expected probe tables, but no journal tenants.
        await client`create table public.seed_meta (id integer primary key, version text, mode text)`;
        await client`create table public."user" (id text primary key)`;
        await client`create table public.tenants (id text primary key)`;
        await client`create table public.claim_counters
          (tenant_id text, year integer, last_number integer, primary key (tenant_id, year))`;
        await client`create schema shadow`;
        await client`create table shadow.tenants (like public.tenants including all)`;
        await client`create table shadow.claim_counters (like public.claim_counters including all)`;
        await client`insert into shadow.tenants (id) values ('tenant_ks')`;
        await client`insert into shadow.claim_counters (tenant_id, year, last_number)
          values ('tenant_ks', 2026, 42)`;
        const readShadow = async () => ({
          tenants: [...(await client`select * from shadow.tenants order by id`)],
          counters: [
            ...(await client`select * from shadow.claim_counters order by tenant_id, year`),
          ],
        });
        const before = await readShadow();
        assert.ok(before.tenants.length > 0 && before.counters.length > 0);
        assert.equal((await client`select id from public.tenants`).length, 0);
        assert.equal((await client`select tenant_id from public.claim_counters`).length, 0);
        assert.equal(await readUsers(client), 0);
        assert.equal(await readReceipt(client), undefined);
        await setShadowPath(client, url);
        const [startup] = await withDisposableClient(
          url.toString(),
          { applicationName: 'seed_b2_path_probe' },
          writer => writer`select pg_catalog.current_schemas(false)::text as path`
        );
        assert.equal(startup?.path, '{shadow,public}');
        await withObserver(
          url,
          observer => observedBlock(observer, 'not-journal-baseline'),
          ({ write }) => (write ? 'drop' : undefined)
        );
        assert.deepEqual(await readShadow(), before);
        assert.equal((await client`select id from public.tenants`).length, 0);
        assert.equal((await client`select tenant_id from public.claim_counters`).length, 0);
        assert.equal(await readUsers(client), 0);
        assert.equal(await readReceipt(client), undefined);
      },
      { loopbackOnly: true }
    );
  }
);

test(
  'raw postgres.js legal acceptance inserts the matching member’s English versions',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      const member = { id: 'b2_legal', tenantId: 'tenant_ks', email: 'b2-legal@example.test' };
      await client`insert into public."user"
        (id, name, email, "emailVerified", "createdAt", "updatedAt", tenant_id, role)
        values (${member.id}, 'Probe', ${member.email}, false, now(), now(), ${member.tenantId}, 'member')`;
      const versions = await client`select kind as document_kind, version as document_version,
        locale, text_sha256 from public.legal_document_versions where locale = 'en' order by kind`;
      assert.deepEqual(
        versions.map(row => row.document_kind),
        ['privacy_notice', 'terms']
      );
      await withObserver(url, async observer => {
        const source = `
          const { seedLegalAcceptance } = ((m) => m.default ?? m)(await import('./src/seed-golden/index.ts'));
          await seedLegalAcceptance([${JSON.stringify(member)}]);
          console.log('RAW_LEGAL_ACCEPTANCE_DONE');
        `;
        assertOutput(
          await startChild(observer.url, { source }).done,
          0,
          'RAW_LEGAL_ACCEPTANCE_DONE'
        );
        assert.ok(
          observer.statements.some(({ text }) =>
            /^\s*insert into public\.legal_acceptances\b/i.test(text)
          )
        );
      });
      const rows = await client`select tenant_id, subject_user_id, document_kind, document_version,
        locale, text_sha256, source_surface from public.legal_acceptances order by document_kind`;
      assert.deepEqual(
        [...rows],
        versions.map(version => ({
          ...version,
          tenant_id: member.tenantId,
          subject_user_id: member.id,
          source_surface: 'member_activation',
        }))
      );
    });
  }
);

test(
  'a cross-schema agent_settings child changes the fingerprint and is refused before any row probe',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      const inspect = () =>
        drizzle(client, { schema }).transaction(async tx => {
          await tx.execute(sql`set local search_path = public`);
          return readFirstBuildSchema(tx);
        });
      const before = await inspect();
      assert.ok(before.facts.includes('["inheritance", []]'));
      await client`create schema b2_inheritance`;
      const [extension] = await client<{ available: boolean }[]>`
        select exists (select 1 from pg_catalog.pg_available_extensions where name = 'postgres_fdw')
          as available
      `;
      if (extension.available) {
        await client`create extension postgres_fdw with schema b2_inheritance`;
        // A server without connection options or a user mapping cannot connect.
        await client`create server b2_inheritance_probe foreign data wrapper postgres_fdw`;
        await client`create foreign table b2_inheritance.agent_settings_child ()
          inherits (public.agent_settings) server b2_inheritance_probe`;
      } else {
        t.diagnostic('postgres_fdw unavailable on this scratch server; using a local child');
        await client`create table b2_inheritance.agent_settings_child () inherits (public.agent_settings)`;
      }
      const after = await inspect();
      const inheritance = after.facts
        .map(fact => JSON.parse(fact))
        .filter(fact => fact[0] === 'inheritance');
      assert.deepEqual(inheritance, [
        [
          'inheritance',
          [
            [
              'public',
              'agent_settings',
              'b2_inheritance',
              'agent_settings_child',
              extension.available ? 'f' : 'r',
            ],
          ],
        ],
      ]);
      assert.notEqual(after.fingerprint, before.fingerprint);
      await withObserver(url, async observer => {
        await observedBlock(observer, 'schema-differs');
        assert.ok(observer.statements.some(({ text }) => text.includes('pg_catalog.pg_inherits')));
        assert.ok(observer.statements.every(({ text }) => !/\bfrom public\./i.test(text)));
      });
      assert.equal(await readReceipt(client), undefined);
    });
  }
);

async function inspectFreshScratch(client: ScratchClient) {
  return drizzle(client, { schema }).transaction(async tx => {
    await tx.execute(sql`set local search_path = public`);
    await tx.execute(sql`set local time zone 'UTC'`);
    const summary = await readFirstBuildSchema(tx);
    const tables: Record<string, unknown[]> = {};
    const inventory = await readFirstBuildRelationInventory(tx);
    for (const { relname, relkind } of inventory) {
      if (relkind !== 'r' && relkind !== 'p') continue;
      const pinned = baseline.tables[relname];
      if (pinned) {
        tables[relname] = (await readPinnedRows(tx, relname, pinned)).map(row => row.projection);
      } else {
        const [row] = await tx.execute<{ present: boolean }>(sql`
          select exists (select 1 from public.${sql.identifier(relname)}) as present
        `);
        assert.equal(
          row.present,
          false,
          `unreviewed populated relation in fresh scratch: ${relname}`
        );
      }
    }
    return { ...summary, tables };
  });
}

test(
  'full journal: live fingerprint, populated inventory and rows equal the reviewed snapshot',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async client => {
      const live = await inspectFreshScratch(client);
      const pinnedFingerprint = baseline.fingerprints[String(live.major)];
      const pinnedRows = Object.fromEntries(
        Object.entries(baseline.tables).map(([name, pin]) => [name, pin.rows])
      );
      if (
        live.fingerprint !== pinnedFingerprint ||
        !Object.values(pinnedRows).every(Array.isArray)
      ) {
        await withFullJournal(async other => {
          const fresh = await inspectFreshScratch(other);
          const multiset = (left: string[], right: string[]) => {
            const remaining = [...right];
            return left.filter(fact => {
              const index = remaining.indexOf(fact);
              if (index < 0) return true;
              remaining.splice(index, 1);
              return false;
            });
          };
          assert.deepEqual(
            multiset(live.facts, fresh.facts),
            [],
            'facts present only on the first fresh scratch'
          );
          assert.deepEqual(
            multiset(fresh.facts, live.facts),
            [],
            'facts present only on the second fresh scratch'
          );
          assert.deepEqual(
            live.tables,
            fresh.tables,
            'fresh scratch projections agree across builds'
          );
        });
        assert.fail(
          `Review the live fresh-scratch pins for PostgreSQL ${live.major}: ${JSON.stringify(
            {
              fingerprint: live.fingerprint,
              rows: live.tables,
            },
            null,
            2
          )}`
        );
      }
      assert.deepEqual(live.tables, pinnedRows);
      await approvedBaseline(client);
    });
  }
);
