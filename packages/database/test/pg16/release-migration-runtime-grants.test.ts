import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import { inspectReleaseRuntimeAcl } from '../../src/release-runtime-acl';
import type { RuntimeGrantsPins } from '../../src/release-runtime-grants-expand';
import { runtimeGrantsMigrationTags } from '../../src/release-runtime-grants-migrations';
import { inspectReleaseRuntime } from '../../src/release-runtime-posture';
import { sha256 } from '../../src/release-migrations';
import { sponsorRuntimeRole } from '../../src/release-sponsor-checkpoint';
import { withReleaseInspection } from '../release-inspection.test-support';
import { assertRuntimeAcl } from '../runtime-grants.manifest';
import {
  createRuntimeLogin,
  proveRuntimeDenials,
  withCapabilityDatabase,
  withForeignOwnerCluster,
} from './release-foreign-owner-cluster.fixture';
import { assertCatalog, candidate, type Fixture } from './release-foreign-owner.fixture';
import { assertLedger, assertRefusal } from './release-migration-fixture';
import { folder, policy } from './release-migration-journal.fixture';
import {
  nextTag,
  proveTwoGrantBoundaries,
  RollbackAclProbe,
  tag,
  throughContract,
} from './release-migration-runtime-grants-boundaries.proof';
import type { ScratchClient } from './scratch-database';

const role = sponsorRuntimeRole;
type ScratchTransaction = Parameters<Parameters<ScratchClient['begin']>[1]>[0];

async function throughRateCheckContract(fixture: Fixture) {
  const plan = await fixture.expand();
  assert.equal(plan.expand.tag, '0112_wp07_rate_check_expand');
  assert.equal(plan.contract?.tag, '0113_wp07_rate_check_contract');
  assert.equal(plan.finalCount, throughContract);
  const result = await fixture.run('contract', fixture.approval());
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).status, 'contracted');
  await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));
}

async function probePins(
  fixture: Fixture,
  verifyRoutinePin?: (tx: ScratchTransaction) => Promise<unknown>,
  index = 116
) {
  return fixture.withOwner(async owner => {
    let pins: { baseline: string; final: string } | undefined;
    await assert.rejects(
      owner.begin(async tx => {
        await tx`set local search_path = public, pg_temp`;
        for (const statement of fixture.journal.migrations
          .slice(throughContract, index)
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
        await tx`set local search_path = public, pg_temp`;
        for (const statement of fixture.journal.migrations[index].sql) await tx.unsafe(statement);
        await tx`set local search_path = pg_catalog, pg_temp`;
        pins = { baseline, final: await probe() };
        throw new RollbackAclProbe();
      }),
      RollbackAclProbe
    );
    assert.ok(pins);
    return pins;
  });
}

async function prepareRuntimeLogin(client: ScratchClient, fixture: Fixture) {
  // The fixture's database identity lookup opens a session. The release target must be idle.
  await client.end({ timeout: 5 });
  return fixture.withOwner(async owner => {
    const url = await createRuntimeLogin(owner);
    await owner`grant usage on schema public to ${owner(role)}`;
    return url;
  });
}

test('PG16 CLI refuses unknown runtime-grants boundaries before the suffix commits', async t => {
  await withForeignOwnerCluster(async () => {
    const { dir, entries, writeJournal } = candidate(t, 116);
    const previous = entries[116];
    writeJournal([...entries, { ...previous, idx: 117, when: previous.when + 1, tag: nextTag }]);
    writeFileSync(
      join(dir, `${nextTag}.sql`),
      `select public.interdomestik_apply_runtime_grants('${role}')`
    );
    await withCapabilityDatabase(
      {
        t,
        dir,
      },
      async (client, fixture) => {
        await prepareRuntimeLogin(client, fixture);
        await throughRateCheckContract(fixture);
        const pin = { baseline: 'a'.repeat(64), final: 'b'.repeat(64) };
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({ ...fixture.config, runtimeGrantsAclSha256: { [tag]: pin } })
        );
        assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED');
        await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));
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
        await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));
      }
    );
  });
});

test('PG16 CLI admits intact 0114 and keeps 0113 recoverable until 0116 ACLs commit', async t => {
  await withForeignOwnerCluster(async () => {
    await withCapabilityDatabase(
      {
        t,
        dir: candidate(t, 116).dir,
      },
      async (client, fixture) => {
        const runtimeUrl = await prepareRuntimeLogin(client, fixture);
        await throughRateCheckContract(fixture);
        const pins = await probePins(fixture);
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
        const { plan, sponsorEvidence: reference, status } = JSON.parse(result.stdout);
        assert.equal(status, 'expanded');
        assert.equal(plan.beforeCount, throughContract);
        assert.equal(plan.expandCount, 117);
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
        for (const [event, expected] of [
          [baseline, pins.baseline],
          [final, pins.final],
        ] as const) {
          const { target, acl } = event.evidence;
          assert.equal(sha256(JSON.stringify({ posture: target.posture, acl })), expected);
        }
        assertRuntimeAcl(final.evidence.acl, role);
        await fixture.withOwner(async owner => {
          assertRuntimeAcl(await withReleaseInspection(owner, inspectReleaseRuntimeAcl), role);
          await assertLedger(owner, fixture.journal, 117);
          await assertCatalog(owner);
        });
        await proveRuntimeDenials(runtimeUrl);

        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({
            ...fixture.config,
            runtimeGrantsAclSha256: { [tag]: pins, [nextTag]: pins },
          })
        );
        assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED');
        await fixture.withOwner(owner => assertLedger(owner, fixture.journal, 117));
      }
    );
  });
});

test('PG16 CLI requires the separate P0001 ACL pins and admits the exact replacement', async t => {
  await withForeignOwnerCluster(async () => {
    await withCapabilityDatabase({ t, dir: folder }, async (client, fixture) => {
      await prepareRuntimeLogin(client, fixture);
      await throughRateCheckContract(fixture);
      const p0001 = '0117_p0001_platform_jwt_exp';
      assert.equal(fixture.journal.entries[117].tag, p0001);
      const previousPins = await probePins(fixture);
      const p0001Pins = await probePins(fixture, undefined, 117);
      const configure = (pins: RuntimeGrantsPins) => {
        writeFileSync(
          fixture.files('config.json'),
          JSON.stringify({ ...fixture.config, runtimeGrantsAclSha256: pins })
        );
      };
      const rejectedPins: RuntimeGrantsPins[] = [
        { [tag]: previousPins },
        { [tag]: previousPins, [p0001]: { ...p0001Pins, final: 'f'.repeat(64) } },
      ];
      for (const denied of rejectedPins) {
        configure(denied);
        assertRefusal(await fixture.run('expand'), 'RUNTIME_GRANTS_ACL_PIN_MISMATCH');
        await fixture.withOwner(owner => assertLedger(owner, fixture.journal, throughContract));
      }
      configure({ [tag]: previousPins, [p0001]: p0001Pins });
      const result = await fixture.run('expand');
      assert.equal(result.code, 0, result.stderr);
      const { plan, status, sponsorEvidence } = JSON.parse(result.stdout);
      assert.equal(status, 'expanded');
      assert.equal(plan.expandCount, 118);
      const events = readFileSync(
        join(fixture.config.attemptDirectory, sponsorEvidence.file),
        'utf8'
      )
        .trimEnd()
        .split('\n')
        .map(line => JSON.parse(line))
        .filter(event => event.tag === p0001);
      assert.deepEqual(
        events.map(event => [event.type, event.evidence.target.ledger.length]),
        [
          ['runtime-grants-baseline', 117],
          ['runtime-grants-final', 118],
        ]
      );
      assert.equal(events[0].transactionId, events[1].transactionId);
      assertRuntimeAcl(events[1].evidence.acl, role);
      await fixture.withOwner(owner => assertLedger(owner, fixture.journal, 118));
    });
  });
});
