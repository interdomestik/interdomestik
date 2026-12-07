import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import { migrateJournalThrough } from '../journal-prefix.support';
import { quoteIdentifier } from '../rls-test-connection';
import { withScratchDatabase } from './scratch-database';
import {
  approvedBaseline,
  assertNoWrites,
  assertOutput,
  claim,
  contentHashes,
  migrations,
  observedBlock,
  readReceipt,
  realCli,
  seedScratchSkipReason,
  startChild,
  testTimeout,
  withFullJournal,
  withObserver,
  withSeedScratch,
} from './seed-golden-first-build.fixture';

const mutations: [name: string, statement: string, reason: string][] = [
  [
    'an extra tenant',
    `insert into public.tenants (id, name, legal_name, country_code, code)
    values ('b2_probe', 'Probe', 'Probe', 'MK', 'B2')`,
    'pinned-rows-differ',
  ],
  [
    'an extra user',
    `insert into public."user" (id, name, email, "emailVerified", "createdAt", "updatedAt", tenant_id)
    values ('b2_probe', 'Probe', 'b2@example.test', false, now(), now(), 'tenant_ks')`,
    'unexpected-rows',
  ],
  [
    'a receipt with no users',
    `insert into public.seed_meta (id, version, mode, seed_base_time, run_by)
    values (1, 'ordinary-probe', 'golden', now(), 'probe')`,
    'receipt-without-users',
  ],
  [
    'a changed journal tenant code',
    "update public.tenants set code = 'B2' where id = 'tenant_ks'",
    'pinned-rows-differ',
  ],
  ['a missing empty table', 'drop table public.agent_settings', 'schema-differs'],
  [
    'a nondefault collation on crm_activities.description',
    'alter table public.crm_activities alter column description type text collate "C"',
    'schema-differs',
  ],
  [
    'a view security option',
    'alter view public.tenant_entity_boundaries reset (security_invoker)',
    'schema-differs',
  ],
  [
    'a changed view definition',
    `create or replace view public.tenant_entity_boundaries
    with (security_invoker = true) as
    select dbl.tenant_id as home_tenant_id, le.id as legal_entity_id, mh.id as marketing_host_id,
      dbl.id as default_booking_link_id, dbl.default_booking_tenant_id,
      coalesce(t.name, le.legal_name) as tenant_name, le.legal_name, le.governing_law, le.terms_version,
      mh.host as marketing_host, mh.label as marketing_host_label
    from public.default_booking_links dbl
    left join public.tenants t on t.id = dbl.tenant_id
    left join public.legal_entities le on le.id = dbl.legal_entity_id
    left join public.marketing_hosts mh on mh.id = dbl.marketing_host_id
    where false`,
    'schema-differs',
  ],
  [
    'an INSERT rewrite rule',
    `create rule b2_probe as on insert to public."user"
    do also notify b2_probe`,
    'schema-differs',
  ],
  [
    'a missing user trigger',
    'drop trigger billing_invoices_scope_guard_trg on public.billing_invoices',
    'schema-differs',
  ],
  [
    'disabled internal tenant foreign-key triggers',
    'alter table public.crm_routing_rules disable trigger all',
    'schema-differs',
  ],
  ['disabled claim RLS', 'alter table public.claim disable row level security', 'schema-differs'],
  [
    'a changed claim policy predicate',
    'alter policy tenant_isolation_claim on public.claim using (false)',
    'schema-differs',
  ],
  ['a missing unique index', 'drop index public.user_member_number_idx', 'schema-differs'],
  [
    'a changed public function body',
    `create or replace function public.billing_invoices_scope_guard_fn()
    returns trigger language plpgsql as $body$ begin return new; end; $body$`,
    'schema-differs',
  ],
  [
    'a changed BEGIN ATOMIC body of claim_document_provenance_ok',
    `create or replace function public.claim_document_provenance_ok(
      p_tenant_id text, p_claim_id text, p_document_id text
    ) returns boolean
    language sql stable strict security invoker set search_path = pg_catalog, pg_temp
    begin atomic
      select false;
    end;`,
    'schema-differs',
  ],
  [
    'a label added to document_category',
    "alter type public.document_category add value 'wp04_probe'",
    'schema-differs',
  ],
];

for (const [name, mutation, reason] of mutations) {
  test(`CLI rejects ${name} with ${reason} and zero writes`, { timeout: testTimeout }, async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await approvedBaseline(client);
      await client.unsafe(mutation);
      const before = await contentHashes(client);
      await withObserver(url, observer => observedBlock(observer, reason));
      assert.deepEqual(await contentHashes(client), before);
      assert.notEqual((await readReceipt(client))?.version, claim);
    });
  });
}

test(
  'CLI rejects a journal built only through 0112 without any writes',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withSeedScratch(async (client, _admin, url) => {
      await migrateJournalThrough(client, migrations, '0112_wp07_rate_check_expand');
      const before = await contentHashes(client);
      await withObserver(url, observer => observedBlock(observer, 'ledger-not-full-journal'));
      assert.deepEqual(await contentHashes(client), before);
      assert.equal(await readReceipt(client), undefined);
    });
  }
);

test(
  'CLI refuses different loopback target identities without opening either connection',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withScratchDatabase(
      'seed_b2_a',
      async (_a, _admin, aUrl) => {
        await withScratchDatabase(
          'seed_b2_b',
          async (_b, _otherAdmin, bUrl) => {
            await withObserver(aUrl, a =>
              withObserver(bUrl, async b => {
                const run = startChild(a.url, { env: { DATABASE_URL_RLS: b.url.toString() } });
                assertOutput(await run.done, 1, 'SEED_REFUSED reason=split-target');
                assert.equal(a.connectionCount, 0);
                assert.equal(b.connectionCount, 0);
              })
            );
          },
          { loopbackOnly: true }
        );
      },
      { loopbackOnly: true }
    );
  }
);

test(
  'CLI rejects a nonlocal seed_meta and any foreign public table before probing rows',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      await client`insert into public."user"
        (id, name, email, "emailVerified", "createdAt", "updatedAt", tenant_id)
        values ('b2_probe', 'Probe', 'b2@example.test', false, now(), now(), 'tenant_ks')`;
      await client`insert into public.seed_meta (id, version, mode, seed_base_time, run_by)
        values (1, 'ordinary-probe', 'golden', now(), 'probe')`;
      await client`alter table public.seed_meta rename to seed_meta_original`;
      const [extension] = await client<{ available: boolean }[]>`
        select exists (select 1 from pg_catalog.pg_available_extensions where name = 'postgres_fdw')
          as available
      `;
      if (extension.available) {
        await client`create extension postgres_fdw with schema public`;
        await client`create server b2_probe foreign data wrapper postgres_fdw`;
        // There is no user mapping, so this foreign table cannot connect to a server.
        await client`create foreign table public.seed_meta (id int, version text) server b2_probe`;
      } else {
        t.diagnostic('postgres_fdw unavailable on this scratch server; using a view for seed_meta');
        await client`create view public.seed_meta as select id, version from public.seed_meta_original`;
      }
      const assertBlockedBeforeProbes = async () =>
        withObserver(url, async observer => {
          await observedBlock(observer, 'schema-differs');
          assert.ok(
            observer.statements.every(
              ({ text }) => !/from public\.(?:seed_meta\b|"user")/i.test(text)
            )
          );
        });
      await assertBlockedBeforeProbes();
      if (extension.available) {
        await client`alter foreign table public.seed_meta rename to b2_unlisted_foreign`;
        await client`alter table public.seed_meta_original rename to seed_meta`;
        await assertBlockedBeforeProbes();
      }
    });
  }
);

test(
  'the hosted decision refuses a real restricted login that sees zero rows behind forced RLS',
  { timeout: testTimeout },
  async t => {
    const scratchSkip = seedScratchSkipReason();
    if (scratchSkip) return t.skip(scratchSkip);
    await withFullJournal(async (client, _admin, url) => {
      const [owner] = await client<
        { count: number }[]
      >`select count(*)::int as count from public.membership_sale_kinds`;
      assert.ok(owner.count > 0);
      const role = 'seed_b2_reader_' + randomBytes(6).toString('hex');
      const identifier = quoteIdentifier(role);
      const fixturePassword = 'test-only-seed-b2-reader';
      await client.unsafe(
        `create role ${identifier} login nosuperuser nobypassrls password '${fixturePassword}'`
      );
      try {
        await client.unsafe(`grant usage on schema public to ${identifier}`);
        await client.unsafe(`grant select on public.membership_sale_kinds to ${identifier}`);
        await withObserver(url, async observer => {
          const restricted = new URL(observer.url);
          restricted.username = role;
          restricted.password = fixturePassword;
          const source = `
          import assert from 'node:assert/strict';
          import { sql } from 'drizzle-orm';
          ${realCli}
          const { decideGoldenNoReset } = ((m) => m.default ?? m)(await import('./src/seed-first-build/index.ts'));
          const { db } = await importSeedDatabase();
          const [row] = await db.execute(sql\`select count(*)::int as count from public.membership_sale_kinds\`);
          assert.equal(row.count, 0);
          console.log('RESTRICTED_FORCED_RLS_CONFIRMED');
          const logicalEnv = {
            DATABASE_URL: 'postgres://postgres@db.wqfdihmugkesueisnpdy.supabase.co:5432/postgres',
            SEED_TARGET_CONFIRM: 'plan070:wqfdihmugkesueisnpdy',
            REQUIRE_RLS_INTEGRATION: '0',
          };
          await runSeedCli(['golden'], logicalEnv, {
            assertSeedTargetAllowed: () => 'confirmed-non-local',
            runGoldenFirstBuild: () => db.transaction(tx => decideGoldenNoReset(tx)),
            exitSeed, console,
          });
        `;
          const result = await startChild(restricted, { source }).done;
          assertOutput(result, 1, 'RESTRICTED_FORCED_RLS_CONFIRMED');
          assertOutput(result, 1, 'SEED_BLOCKED reason=role-cannot-see-all-rows');
          assertNoWrites(observer.statements);
          assert.equal(await readReceipt(client), undefined);
        });
      } finally {
        await client.unsafe(`drop owned by ${identifier}`);
        await client.unsafe(`drop role ${identifier}`);
      }
    });
  }
);
