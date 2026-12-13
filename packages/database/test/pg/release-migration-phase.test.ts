import assert from 'node:assert/strict';
import { cpSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { readReleaseJournal, sha256 } from '../../src/release-migrations';
import { exerciseRefusals, proveContractOnce } from './release-migration-approvals.fixture';
import {
  assertLedger,
  assertRefusal,
  releaseFixture,
  releasePhaseDatabaseUrl,
  scratchOptions,
  withReleaseDatabase,
} from './release-migration-fixture';
import { makeJournal, policy, workspace } from './release-migration-journal.fixture';
import {
  migrateJournal,
  type ScratchClient,
  scratchServerMissing,
  withScratchDatabase,
} from './scratch-database';

const requireDatabase = 'REQUIRE_JOURNAL_SCHEMA_PARITY';

test('CLI checks manifest paths before spending a signed nonce and parses only afterward', async t => {
  const { dir, registry } = makeJournal(t);
  const unusedUrl = new URL(
    'postgres://unused:unused@127.0.0.1:5432/interdomestik_admin_config_unused'
  );
  const fixture = releaseFixture(unusedUrl, { t, dir, registry });
  const approval = fixture.approval({ ...fixture.receipt(), manifestSha256: sha256('{}') });
  const outside = join(workspace(t), 'manifest');
  writeFileSync(outside, '{}');
  const link = fixture.files('linked-manifest');
  symlinkSync(outside, link);
  for (const file of [outside, link]) {
    const input = { ...approval, RELEASE_PHASE_MANIFEST: file };
    assertRefusal(await fixture.run('contract', input), 'RELEASE_PATH_REJECTED');
    assertRefusal(await fixture.run('recover', input), 'RELEASE_PATH_REJECTED');
  }
  const manifest = fixture.files('manifest');
  const input = { ...approval, RELEASE_PHASE_MANIFEST: manifest };
  assertRefusal(await fixture.run('contract', input), 'MANIFEST_MISSING_OR_SIZE');
  const empty = fixture.files('manifest.json');
  writeFileSync(empty, '');
  assertRefusal(await fixture.run('contract', approval), 'MANIFEST_MISSING_OR_SIZE');
  writeFileSync(empty, '{}');
  assertRefusal(await fixture.run('contract', approval), 'RECEIPT_REPLAYED');

  const fresh = fixture.approval({ ...fixture.receipt(), manifestSha256: sha256('{}') });
  const mismatch = { ...fresh, RELEASE_PHASE_MANIFEST: manifest };
  writeFileSync(manifest, '{}');
  assertRefusal(await fixture.run('recover', input), 'MANIFEST_PLAN_MISMATCH');
  assertRefusal(await fixture.run('contract', mismatch), 'MANIFEST_PLAN_MISMATCH');
  assertRefusal(await fixture.run('contract', mismatch), 'RECEIPT_REPLAYED');
});

test('CLI refuses candidate and config inputs outside their declared roots', async t => {
  const { dir, registry } = makeJournal(t);
  const unusedUrl = new URL(
    'postgres://unused:unused@127.0.0.1:5432/interdomestik_admin_config_unused'
  );
  const fixture = releaseFixture(unusedUrl, { t, dir, registry });
  assertRefusal(
    await fixture.run('inspect', { RELEASE_PHASE_CANDIDATE_ROOT: workspace(t) }),
    'RELEASE_PATH_REJECTED'
  );

  const outsideConfig = join(workspace(t), 'config.json');
  writeFileSync(outsideConfig, JSON.stringify(fixture.config));
  const link = fixture.files('linked-config.json');
  symlinkSync(outsideConfig, link);
  assertRefusal(
    await fixture.run('expand', { RELEASE_PHASE_CONFIG: link }),
    'RELEASE_PATH_REJECTED'
  );
});

test('release fixture and CLI refuse a Drizzle directory symlinked outside the export', async t => {
  const { dir: outside } = makeJournal(t, { names: ['0000_base'] });
  const candidateRoot = workspace(t);
  const dir = join(candidateRoot, 'drizzle');
  cpSync(outside, dir, { recursive: true });
  const unusedUrl = new URL(
    'postgres://unused:unused@127.0.0.1:5432/interdomestik_admin_config_unused'
  );
  const inputs = { t, dir, registry: policy, candidateRoot };
  const fixture = releaseFixture(unusedUrl, inputs);
  const inside = await fixture.run('inspect');
  assert.equal(inside.code, 0, inside.stderr);

  rmSync(dir, { recursive: true });
  symlinkSync(outside, dir);
  assert.throws(() => releaseFixture(unusedUrl, inputs), /RELEASE_PATH_REJECTED/u);
  assertRefusal(await fixture.run('inspect'), 'RELEASE_PATH_REJECTED');
});

async function assertOldWriter(client: ScratchClient) {
  const columns = await client`SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'writer' ORDER BY ordinal_position`;
  assert.deepEqual(
    columns.map(row => row.column_name),
    ['id', 'legacy', 'replacement']
  );
  const [written] = await client`INSERT INTO writer (legacy) VALUES (42) RETURNING replacement`;
  assert.equal(written.replacement, 0);
}

test('PostgreSQL CLI uses a suffixless manifest for expand, contract and recovery', async t => {
  const missing = scratchServerMissing(requireDatabase, releasePhaseDatabaseUrl());
  if (missing) return t.skip(missing);
  const { dir, registry } = makeJournal(t);
  await withReleaseDatabase(
    'interdomestik_admin_config_phase',
    { t, dir, registry, manifestName: 'manifest' },
    async (client, fixture) => {
      const plan = await fixture.expand();
      assert.equal(plan.expand.tag, '0001_writer_expand');
      assert.equal(plan.contract?.tag, '0002_writer_contract');
      await assertLedger(client, fixture.journal, 2);
      assertRefusal(await fixture.run('recover'), 'RECOVERY_AT_EXPAND');
      await exerciseRefusals(t, fixture, async () => {
        await assertLedger(client, fixture.journal, 2);
        await assertOldWriter(client);
      });
      await proveContractOnce(fixture);
      await assertLedger(client, fixture.journal, 3);
      const recovered = await fixture.run('recover');
      assert.equal(recovered.code, 0, recovered.stderr);
      assert.equal(JSON.parse(recovered.stdout).status, 'verified-committed');
      const competingRecovery = await client.begin(async tx => {
        await tx`SELECT pg_catalog.pg_advisory_xact_lock(673167055, -773281837)`;
        const recovery = fixture.run('recover');
        const deadline = Date.now() + 10_000;
        while (true) {
          const [lock] = await tx`
            SELECT EXISTS (
              SELECT 1 FROM pg_catalog.pg_locks WHERE NOT granted AND locktype = 'advisory'
                AND database = (SELECT oid FROM pg_catalog.pg_database WHERE datname = current_database())
            ) AS waiting
          `;
          if (lock.waiting) break;
          assert.ok(Date.now() < deadline, 'Recovery must wait on the original transaction');
          await delay(50);
        }
        await tx`ALTER TABLE writer ADD COLUMN legacy integer NOT NULL DEFAULT 0`;
        return { recovery };
      });
      await assertLedger(client, fixture.journal, 3);
      assertRefusal(await competingRecovery.recovery, 'PHASE_SCHEMA_DIVERGENT');
      await client`ALTER TABLE writer DROP COLUMN legacy`;
      await fixture.expand();
      await assertLedger(client, fixture.journal, 4);
      await client`INSERT INTO writer (replacement, suffix) VALUES (1, 2)`;
    }
  );
});

test('PostgreSQL CLI rolls back a failed contract and refuses divergent ordered history and ACLs', async t => {
  const missing = scratchServerMissing(requireDatabase, releasePhaseDatabaseUrl());
  if (missing) return t.skip(missing);
  const { dir, registry } = makeJournal(t, {
    contract:
      'ALTER TABLE writer DROP COLUMN legacy;--> statement-breakpoint\nSELECT missing_column FROM writer',
  });
  await withReleaseDatabase(
    'interdomestik_admin_config_atomic',
    { t, dir, registry },
    async (client, fixture) => {
      writeFileSync(
        fixture.files('config.json'),
        JSON.stringify({ ...fixture.config, backendMarkerSha256: '0'.repeat(64) })
      );
      assertRefusal(await fixture.run(), 'BACKEND_MISMATCH');
      writeFileSync(fixture.files('config.json'), JSON.stringify(fixture.config));
      await fixture.expand();
      const divergentAttempt = fixture.approval();
      await client`UPDATE drizzle.__drizzle_migrations SET created_at = 90 WHERE id = 1`;
      assertRefusal(await fixture.run('contract', divergentAttempt), 'LEDGER_DIVERGENT');
      await client`UPDATE drizzle.__drizzle_migrations SET created_at = 20 WHERE id = 1`;
      assertRefusal(await fixture.run('contract', divergentAttempt), 'RECEIPT_REPLAYED');
      const aclAttempt = fixture.approval();
      await client`GRANT INSERT ON drizzle.__drizzle_migrations TO PUBLIC`;
      assertRefusal(await fixture.run('contract', aclAttempt), 'MIGRATION_LEDGER_ACL_REJECTED');
      await client`REVOKE INSERT ON drizzle.__drizzle_migrations FROM PUBLIC`;
      assertRefusal(await fixture.run('contract', aclAttempt), 'RECEIPT_REPLAYED');
      await assertLedger(client, fixture.journal, 2);
      await assertOldWriter(client);
      const approval = fixture.approval();
      assertRefusal(await fixture.run('contract', approval), 'MIGRATION_SQL_FAILED');
      assertRefusal(await fixture.run('contract', approval), 'RECEIPT_REPLAYED');
      await assertLedger(client, fixture.journal, 2);
      await assertOldWriter(client);
    }
  );
});

test('PostgreSQL disposable full migration still applies the pair and suffix', async t => {
  const missing = scratchServerMissing(requireDatabase);
  if (missing) return t.skip(missing);
  const { dir, registry } = makeJournal(t);
  await withScratchDatabase(
    'release_phase_disposable',
    async client => {
      await migrateJournal(client, dir);
      await assertLedger(
        client,
        readReleaseJournal(dir, registry, { candidateRoot: dir, policyRoot: dir }),
        4
      );
      await client`INSERT INTO writer (replacement, suffix) VALUES (1, 2)`;
    },
    scratchOptions
  );
});
