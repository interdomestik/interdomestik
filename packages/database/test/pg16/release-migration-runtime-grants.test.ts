import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type postgres from 'postgres';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import {
  expandWithRuntimeGrants,
  pendingRuntimeGrantsBoundaries,
  type RuntimeGrantsPins,
} from '../../src/release-runtime-grants-expand';
import { runtimeGrantsMigrationTags } from '../../src/release-runtime-grants-migrations';
import { inspectReleaseRuntimeAcl } from '../../src/release-runtime-acl';
import { inspectReleaseRuntime } from '../../src/release-runtime-posture';
import { readReleaseJournal, sha256 } from '../../src/release-migrations';
import { sponsorRuntimeRole } from '../../src/release-sponsor-checkpoint';
import { assertRuntimeAcl } from '../runtime-grants.manifest';
import { assertLedger, assertRefusal, withReleaseDatabase } from './release-migration-fixture';
import { folder, policy, workspace } from './release-migration-journal.fixture';
import { withGrantsRole } from './wp16-1-runtime-grants.test-support';

const role = sponsorRuntimeRole;
const tag = '0116_wp15_runtime_grants';
const nextTag = '0117_test_runtime_grants_recovery';
const throughContract = 114;
const fullJournal = readReleaseJournal(folder, policy, {
  candidateRoot: folder,
  policyRoot: folder,
});

function candidateWithoutOwnershipTransfer(t: TestContext) {
  const dir = workspace(t);
  mkdirSync(join(dir, 'meta'));
  copyFileSync(join(folder, 'meta/_journal.json'), join(dir, 'meta/_journal.json'));
  for (const { tag } of fullJournal.entries) {
    const source = join(folder, `${tag}.sql`);
    const dest = join(dir, `${tag}.sql`);
    if (tag === '0114_wp12_1_inbound_documents') {
      const original = readFileSync(source, 'utf8');
      const statements = original.split('--> statement-breakpoint');
      const kept = statements.filter(
        sql => !sql.includes('ALTER FUNCTION public.claim_inbound_lock_staff_branch')
      );
      assert.equal(
        kept.length,
        statements.length - 1,
        'only the 0114 ownership transfer is omitted'
      );
      writeFileSync(dest, kept.join('--> statement-breakpoint'));
    } else {
      copyFileSync(source, dest);
    }
  }
  return dir;
}

type ReleaseFixture = Parameters<Parameters<typeof withReleaseDatabase>[2]>[1];

async function throughRateCheckContract(fixture: ReleaseFixture) {
  const plan = await fixture.expand();
  assert.equal(plan.expand.tag, '0112_wp07_rate_check_expand');
  assert.equal(plan.contract?.tag, '0113_wp07_rate_check_contract');
  assert.equal(plan.finalCount, throughContract);
  const result = await fixture.run('contract', fixture.approval());
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'contracted');
}

class RollbackAclProbe extends Error {}

async function probePins(
  fixture: ReleaseFixture,
  verifyRoutinePin?: (tx: postgres.TransactionSql) => Promise<unknown>
) {
  return fixture.withOwner(async owner => {
    let pins: { baseline: string; final: string } | undefined;
    await assert.rejects(
      owner.begin(async tx => {
        for (const statement of fixture.journal.migrations
          .slice(throughContract, 116)
          .flatMap(item => item.sql))
          await tx.unsafe(statement);
        await tx`set local search_path = pg_catalog, pg_temp`;
        const inspect = async (sql: typeof tx) => {
          const releaseSql = sql as unknown as MigrationExecutionSql;
          return sha256(
            JSON.stringify({
              posture: await inspectReleaseRuntime(releaseSql),
              acl: await inspectReleaseRuntimeAcl(releaseSql),
            })
          );
        };
        const probe = async () => {
          const pin = await inspect(tx);
          if (verifyRoutinePin) {
            await assert.rejects(
              tx.savepoint(async sp => {
                await verifyRoutinePin(sp);
                assert.notEqual(await inspect(sp), pin);
                throw new RollbackAclProbe();
              }),
              RollbackAclProbe
            );
          }
          return pin;
        };
        const baseline = await probe();
        for (const statement of fixture.journal.migrations[116].sql) await tx.unsafe(statement);
        pins = { baseline, final: await probe() };
        throw new RollbackAclProbe();
      }),
      RollbackAclProbe
    );
    assert.ok(pins);
    return pins;
  });
}

async function proveTwoGrantBoundaries(fixture: ReleaseFixture) {
  const original = fixture.journal.migrations[116];
  const replacement = original.sql.find(statement =>
    /^\s*CREATE OR REPLACE FUNCTION public\.interdomestik_apply_runtime_grants/u.test(statement)
  );
  assert.ok(replacement);
  const modified = replacement.replace(
    'GRANT SELECT ON public.referrals TO %I',
    'GRANT SELECT (id) ON public.referrals TO %I'
  );
  assert.notEqual(modified, replacement);
  const replacementSql = [modified, `select public.interdomestik_apply_runtime_grants('${role}')`];
  const newEntry = {
    tag: nextTag,
    idx: 117,
    when: original.folderMillis + 1,
    hash: sha256(replacementSql.join('\n')),
  };
  const journal = {
    ...fixture.journal,
    entries: [...fixture.journal.entries, newEntry],
    migrations: [
      ...fixture.journal.migrations,
      {
        sql: replacementSql,
        hash: newEntry.hash,
        folderMillis: newEntry.when,
      },
    ],
  };

  await fixture.withOwner(async owner => {
    const rehearse = (
      work: (
        tx: MigrationExecutionSql,
        apply: (from: number, through: number) => Promise<void>
      ) => Promise<void>
    ) =>
      assert.rejects(
        owner.begin(async handle => {
          const tx = handle as unknown as MigrationExecutionSql;
          const apply = async (from: number, through: number) => {
            await tx`set local search_path = public, pg_temp`;
            for (const migration of journal.migrations.slice(from, through)) {
              for (const statement of migration.sql) await tx.unsafe(statement);
              await tx`insert into drizzle.__drizzle_migrations (hash, created_at)
              values (${migration.hash}, ${migration.folderMillis})`;
            }
            await tx`set local search_path = pg_catalog, pg_temp`;
          };
          await apply(throughContract, 116);
          await work(tx, apply);
          throw new RollbackAclProbe();
        }),
        RollbackAclProbe
      );
    const pins: RuntimeGrantsPins = {};
    await rehearse(async (tx, apply) => {
      const pin = async () =>
        sha256(
          JSON.stringify({
            posture: await inspectReleaseRuntime(tx),
            acl: await inspectReleaseRuntimeAcl(tx),
          })
        );
      for (const entry of journal.entries.slice(116)) {
        const baseline = await pin();
        await apply(entry.idx, entry.idx + 1);
        pins[entry.tag] = { baseline, final: await pin() };
      }
    });
    const pending = pendingRuntimeGrantsBoundaries(
      journal,
      { beforeCount: 116, expandCount: 118 },
      [...runtimeGrantsMigrationTags, nextTag]
    );
    assert.deepEqual(
      pending.map(entry => entry.tag),
      [tag, nextTag]
    );
    await rehearse(async (tx, apply) => {
      const records: string[] = [];
      const transactions = new Set<string>();
      await expandWithRuntimeGrants(
        tx,
        journal,
        pending,
        118,
        true,
        {
          pins,
          record(transaction, event) {
            records.push(`${event.tag} ${event.type} ${event.evidence.target.ledger.length}`);
            transactions.add(transaction);
          },
        },
        apply
      );
      assert.deepEqual(records, [
        `${tag} runtime-grants-baseline 116`,
        `${tag} runtime-grants-final 117`,
        `${nextTag} runtime-grants-baseline 117`,
        `${nextTag} runtime-grants-final 118`,
      ]);
      assert.equal(transactions.size, 1);
    });
  });
}

type Prepare = NonNullable<Parameters<typeof withReleaseDatabase>[1]['prepare']>;

const prepareRole: Prepare = async owner => {
  await owner`grant usage on schema public to ${owner(role)}`;
};

test('PG16 CLI refuses unknown runtime-grants boundaries before the suffix commits', async t => {
  await withGrantsRole(t, async () => {
    const dir = candidateWithoutOwnershipTransfer(t);
    const path = join(dir, 'meta/_journal.json');
    const journal = JSON.parse(readFileSync(path, 'utf8'));
    const previous = journal.entries.at(-1);
    journal.entries.push({ ...previous, idx: 117, when: previous.when + 1, tag: nextTag });
    writeFileSync(path, JSON.stringify(journal));
    writeFileSync(
      join(dir, `${nextTag}.sql`),
      `select public.interdomestik_apply_runtime_grants('${role}')`
    );
    await withReleaseDatabase(
      'interdomestik_admin_config_b1_unknown',
      { t, dir, registry: policy, prepare: prepareRole },
      async (client, fixture) => {
        await throughRateCheckContract(fixture);
        const pin = { baseline: 'a'.repeat(64), final: 'b'.repeat(64) };
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({ ...fixture.config, runtimeGrantsAclSha256: { [tag]: pin } })
        );
        assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED');
        await assertLedger(client, fixture.journal, throughContract);
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            registrySha256: sha256(
              JSON.stringify({
                contractRegistrySha256: sha256(readFileSync(policy)),
                runtimeGrantsMigrationTags: [...runtimeGrantsMigrationTags, nextTag],
              })
            ),
          })
        );
        assertRefusal(await fixture.run('expand'), 'CANDIDATE_PIN_MISMATCH');
        await assertLedger(client, fixture.journal, throughContract);
      }
    );
  });
});

test('PG16 CLI keeps the 0113 receipt recoverable until the 0116 ACL boundary commits', async t => {
  await withGrantsRole(t, async () => {
    const dir = candidateWithoutOwnershipTransfer(t);
    await withReleaseDatabase(
      'interdomestik_admin_config_b1_acl',
      { t, dir, registry: policy, prepare: prepareRole },
      async (client, fixture) => {
        await throughRateCheckContract(fixture);
        const pins = await probePins(fixture);
        await proveTwoGrantBoundaries(fixture);
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            runtimeGrantsAclSha256: { [tag]: { baseline: pins.baseline } },
          })
        );
        assertRefusal(await fixture.run('expand'), 'OWNER_CONFIG_INVALID');
        for (const [label, supplied] of [
          ['missing', undefined],
          ['wrong baseline', { baseline: 'a'.repeat(64), final: pins.final }],
          ['wrong final', { baseline: pins.baseline, final: 'b'.repeat(64) }],
        ] as const) {
          const config = {
            ...fixture.config,
            runtimeGrantsAclSha256: supplied && { [tag]: supplied },
          };
          writeFileSync(fixture.files('config.json'), JSON.stringify(config));
          assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_ACL_PIN_MISMATCH');
          await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));
          const recover = await fixture.run('recover');
          assert.equal(recover.code, 0, label);
          assert.equal(JSON.parse(recover.stdout).status, 'verified-committed', label);
        }

        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            attemptDirectory: fixture.files('no-evidence-store'),
            runtimeGrantsAclSha256: { [tag]: pins },
          })
        );
        assertRefusal(await fixture.run('expand'), 'SPONSOR_EVIDENCE_STORE_REJECTED');
        await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));

        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            runtimeGrantsAclSha256: { [tag]: pins },
          })
        );
        const result = await fixture.run('expand');
        assert.equal(result.code, 0, result.stderr);
        const { sponsorEvidence: reference } = JSON.parse(result.stdout);
        const raw = readFileSync(join(fixture.config.attemptDirectory, reference.file), 'utf8');
        assert.equal(reference.sha256, sha256(raw));
        const [baseline, final] = raw
          .trimEnd()
          .split('\n')
          .map(line => JSON.parse(line));
        assert.equal(baseline.type, 'runtime-grants-baseline');
        assert.equal(final.type, 'runtime-grants-final');
        assert.equal(baseline.tag, tag);
        assert.equal(final.tag, tag);
        assert.equal(baseline.transactionId, final.transactionId);
        assert.equal(baseline.evidence.target.ledger.length, 116);
        assert.equal(final.evidence.target.ledger.length, 117);
        assertRuntimeAcl(final.evidence.acl, role);
        assertRuntimeAcl(await inspectReleaseRuntimeAcl(client), role);
        await assertLedger(client, fixture.journal, 117);

        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            runtimeGrantsAclSha256: { [tag]: pins, [nextTag]: pins },
          })
        );
        assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED');
        await assertLedger(client, fixture.journal, 117);
      }
    );

    await withReleaseDatabase(
      'interdomestik_admin_config_b1_unadmitted',
      {
        t,
        dir: folder,
        registry: policy,
        prepare: prepareRole,
      },
      async (client, fixture) => {
        await throughRateCheckContract(fixture);
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            runtimeGrantsAclSha256: { [tag]: { baseline: 'a'.repeat(64), final: 'b'.repeat(64) } },
          })
        );
        // Authority must be checked at the new boundary before attesting the integrated suffix.
        assertRefusal(await fixture.run('expand'), 'MIGRATION_EXECUTION_PUBLIC_SCHEMA_REJECTED');
        await t.test('a protected routine ACL change changes both release pins', async () => {
          await probePins(fixture, async tx => {
            await tx`create role b1_routine_acl_probe nologin`;
            await tx`grant execute on function public.claim_inbound_decision_actor_scope_guard_fn()
                to b1_routine_acl_probe`;
          });
        });
        for (const guard of ['sponsor_reject_update_fn', 'exchange_rate_reject_mutation_fn']) {
          await t.test(`a body change in ${guard} changes both release pins`, async () => {
            await probePins(
              fixture,
              tx => tx`create or replace function public.${tx(guard)}()
                returns trigger language plpgsql security invoker
                set search_path = pg_catalog, public as $$ begin return null; end; $$`
            );
          });
        }
        await assertLedger(client, fixture.journal, throughContract);
      }
    );
  });
});
