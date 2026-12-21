import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import test, { type TestContext } from 'node:test';
import { observeReleasePublicSchema } from '../../src/release-foreign-owner-admissions';
import { inReleaseTransaction } from '../../src/release-journal-ledger';
import { matchesK1Catalog } from '../../src/release-k1-catalog';
import {
  checkK1OwnerAnchor,
  checkK1OwnerPrefix,
  verifyK1ExpandShape,
} from '../../src/release-k1-owner-admission';
import {
  k1Anchor,
  wp18Anchor,
  fenceAnchor,
  k1PolicyAndPrivilegeShape,
} from '../../src/release-k1-pins';
import { sha256 } from '../../src/release-migrations';
import { readReleaseJournal } from '../../src/release-runtime-grants-migrations';
import { migrateJournalThrough } from '../journal-prefix.support';
import {
  withCapabilityDatabase,
  withForeignOwnerCluster,
} from './release-foreign-owner-cluster.fixture';
import { candidate } from './release-foreign-owner.fixture';
import { proveK1Release } from './release-k1-cli.proof';
import { assertRefusal, releaseFixture } from './release-migration-fixture';
import { folder, makeJournal, policy } from './release-migration-journal.fixture';
import { migrateJournal, scratchServerMissing } from './scratch-database';

test('K1 owner admission binds to the exact journal entry', () => {
  const { entries } = readReleaseJournal(folder, policy, {
    candidateRoot: folder,
    policyRoot: folder,
  });
  assert.doesNotThrow(() => checkK1OwnerAnchor(entries));
  const wrongImport = entries.map(entry =>
    entry.idx === wp18Anchor.idx ? { ...entry, when: entry.when + 1 } : entry
  );
  const wrongFence = entries.map(entry =>
    entry.idx === fenceAnchor.idx ? { ...entry, hash: '0'.repeat(64) } : entry
  );
  assert.throws(() => checkK1OwnerAnchor(wrongFence), /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u);
  assert.throws(() => checkK1OwnerAnchor(wrongImport), /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u);
  const divergent = entries.map(entry =>
    entry.idx === k1Anchor.idx ? { ...entry, hash: '0'.repeat(64) } : entry
  );
  assert.throws(() => checkK1OwnerAnchor(divergent), /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u);
  assert.throws(
    () => checkK1OwnerPrefix(0, k1Anchor.idx + 1),
    /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u
  );
});

test('K1 selects only the policy pin for the detected 0036 role pair', () => {
  const { policies, policiesAt0126, privileges } = k1PolicyAndPrivilegeShape;
  for (const environment of ['stock', 'supabaseShaped'] as const) {
    const other = environment === 'stock' ? 'supabaseShaped' : 'stock';
    for (const [count, pair] of [
      [127, policiesAt0126],
      [128, policies],
      [129, policies],
    ] as const) {
      const catalog = { environment, policies: pair[environment], privileges };
      assert.equal(matchesK1Catalog(catalog, count), true);
      for (const wrong of [126, count === 127 ? 128 : 127, 130])
        assert.equal(matchesK1Catalog(catalog, wrong), false);
      assert.equal(matchesK1Catalog({ ...catalog, environment: other }, count), false);
      assert.equal(matchesK1Catalog({ ...catalog, environment: null }, count), false);
      assert.equal(matchesK1Catalog({ ...catalog, privileges: '' }, count), false);
      assert.equal(matchesK1Catalog({ ...catalog, policies: '' }, count), false);
    }
  }
  assert.equal(matchesK1Catalog(undefined, 128), false);
});

test('release CLI rejects malformed binding pins before opening a database', async t => {
  const fixture = releaseFixture(new URL('postgres://127.0.0.1:5432/unused'), {
    t,
    ...makeJournal(t),
  });
  for (const k1BindingSha256 of [null, '', 'A'.repeat(64), [sha256('array')]]) {
    writeFileSync(
      fixture.files('config.json'),
      JSON.stringify({ ...fixture.config, k1BindingSha256 })
    );
    assertRefusal(await fixture.run('expand'), 'OWNER_CONFIG_INVALID');
  }
});

test('release CLI rejects a changed, added or removed binding on recovery before connecting', async t => {
  const fixture = releaseFixture(new URL('postgres://127.0.0.1:5432/unused'), {
    t,
    ...makeJournal(t),
  });
  const pin = sha256('approved');
  for (const [configured, recorded] of [
    [pin, sha256('other')],
    [pin, undefined],
    [undefined, pin],
  ]) {
    writeFileSync(
      fixture.files('config.json'),
      JSON.stringify({ ...fixture.config, k1BindingSha256: configured })
    );
    const { version, commitSha, environment } = fixture.config;
    writeFileSync(
      fixture.files('manifest.json'),
      JSON.stringify({
        version,
        commitSha,
        environment,
        plan: {},
        k1BindingSha256: recorded,
      })
    );
    assertRefusal(await fixture.run('recover'), 'MANIFEST_PLAN_MISMATCH');
  }
});

const capabilityRoles = [
  'interdomestik_wp08_cash_close',
  'interdomestik_k1_role_owner',
  'interdomestik_k1_role_call',
  'interdomestik_k1_roster_call',
  'interdomestik_k1_approval',
];

async function runK1Cli(
  t: TestContext,
  environment: 'stock' | 'supabaseShaped',
  through = k1Anchor.idx
) {
  const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY');
  if (missing) return t.skip(missing);
  const journal = candidate(t, through);
  await withForeignOwnerCluster(async () => {
    await withCapabilityDatabase(
      { t, dir: journal.dir },
      async (client, fixture) => {
        if (environment === 'supabaseShaped') {
          await client`CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS`;
          await client`CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS`;
          await client`CREATE ROLE service_role NOLOGIN NOSUPERUSER BYPASSRLS`;
        }
        await proveK1Release(t, client, fixture, journal, environment);
      },
      // The cluster fixture requires absence up front and owns teardown after database removal.
      [...capabilityRoles, 'anon', 'authenticated', 'service_role']
    );
  });
}

test('PG17.12 release CLI verifies 0125, empty expand, armed re-entry and eligible revert', t =>
  runK1Cli(t, 'stock'));

test('PG17.12 Supabase-shaped release CLI accepts 0036 and refuses K1 policy drift', t =>
  runK1Cli(t, 'supabaseShaped'));

for (const shape of ['stock', 'supabaseShaped'] as const) {
  test(`PG17.12 ${shape} verifies 0126 to 0127, empty and armed re-entry and drift`, t =>
    runK1Cli(t, shape, wp18Anchor.idx));
}

test('PG17.12 verifies K1 routine ownership, function ACLs and dormant shape', async t => {
  const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY');
  if (missing) return t.skip(missing);

  await withForeignOwnerCluster(async () => {
    await withCapabilityDatabase(
      { t, dir: folder },
      async client => {
        await client`ALTER SCHEMA public OWNER TO CURRENT_USER`;
        const observe = async (tx: Parameters<typeof observeReleasePublicSchema>[0]) => {
          const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
          return observeReleasePublicSchema(tx, pid);
        };
        await migrateJournalThrough(client, folder, '0125_wp08_dormant_payment_facts');
        const before = await client.reserve();
        try {
          assert.equal((await observe(before)).k1, 0);
        } finally {
          before.release();
        }
        await migrateJournal(client, folder);
        const catalog = await client.reserve();
        try {
          assert.equal((await observe(catalog)).k1, 11);
          await verifyK1ExpandShape(catalog, 129);

          const routine =
            'public.k1_pilot_role_mutation(text,text,text,uuid,text,text,text,text,uuid)';
          await assert.rejects(
            inReleaseTransaction(catalog, async tx => {
              await tx.unsafe(`GRANT EXECUTE ON FUNCTION ${routine} TO PUBLIC`);
              await observe(tx);
            }),
            /PUBLIC_FOREIGN_OWNER_UNADMITTED/u
          );
          await assert.rejects(
            inReleaseTransaction(catalog, async tx => {
              await tx.unsafe(`ALTER FUNCTION ${routine} SET lock_timeout TO '0'`);
              await observe(tx);
            }),
            /PUBLIC_FOREIGN_OWNER_DEFINITION_MISMATCH/u
          );
          await assert.rejects(
            inReleaseTransaction(catalog, async tx => {
              await tx`ALTER TABLE public.user_roles DISABLE TRIGGER k1_grants_legacy_close`;
              await verifyK1ExpandShape(tx, 129);
            }),
            /K1_EXPAND_SCHEMA_DIVERGENT/u
          );
          await assert.rejects(
            inReleaseTransaction(catalog, async tx => {
              await tx`DROP POLICY k1_receipt_append ON public.pilot_role_receipts`;
              await verifyK1ExpandShape(tx, 129);
            }),
            /K1_EXPAND_SCHEMA_DIVERGENT/u
          );
          await assert.rejects(
            inReleaseTransaction(catalog, async tx => {
              await tx`REVOKE INSERT ON public.pilot_role_receipts FROM interdomestik_k1_role_owner`;
              await verifyK1ExpandShape(tx, 129);
            }),
            /K1_EXPAND_SCHEMA_DIVERGENT/u
          );
        } finally {
          catalog.release();
        }
      },
      capabilityRoles
    );
  });
});
