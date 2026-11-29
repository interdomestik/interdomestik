import assert from 'node:assert/strict';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import {
  expandWithRuntimeGrants,
  pendingRuntimeGrantsBoundaries,
  type RuntimeGrantsPins,
} from '../../src/release-runtime-grants-expand';
import { runtimeGrantsMigrationTags } from '../../src/release-runtime-grants-migrations';
import { inspectReleaseRuntimeAcl } from '../../src/release-runtime-acl';
import { inspectReleaseRuntime } from '../../src/release-runtime-posture';
import { sha256 } from '../../src/release-migrations';
import { sponsorRuntimeRole } from '../../src/release-sponsor-checkpoint';
import { runSequentially } from '../in-order';
import type { Fixture } from './release-foreign-owner.fixture';

export const tag = '0116_wp15_runtime_grants';
export const nextTag = '0117_test_runtime_grants_recovery';
export const throughContract = 114;

export class RollbackAclProbe extends Error {}

async function applyBoundaryMigrations(
  tx: MigrationExecutionSql,
  migrations: Fixture['journal']['migrations'],
  from: number,
  through: number
): Promise<void> {
  await tx`set local search_path = public, pg_temp`;
  await runSequentially(migrations.slice(from, through), async migration => {
    await runSequentially(migration.sql, async statement => {
      await tx.unsafe(statement);
    });
    await tx`insert into drizzle.__drizzle_migrations (hash, created_at)
              values (${migration.hash}, ${migration.folderMillis})`;
  });
  await tx`set local search_path = pg_catalog, pg_temp`;
}

export async function proveTwoGrantBoundaries(fixture: Fixture) {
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
  const replacementSql = [
    modified,
    `select public.interdomestik_apply_runtime_grants('${sponsorRuntimeRole}')`,
  ];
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
          const apply = (from: number, through: number) =>
            applyBoundaryMigrations(tx, journal.migrations, from, through);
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
      await runSequentially(journal.entries.slice(116), async entry => {
        const baseline = await pin();
        await apply(entry.idx, entry.idx + 1);
        pins[entry.tag] = { baseline, final: await pin() };
      });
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
