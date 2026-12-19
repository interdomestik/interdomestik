import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import test from 'node:test';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import { observeReleasePublicSchema } from '../../src/release-foreign-owner-admissions';
import { readReleaseJournal } from '../../src/release-migration-journal';
import {
  checkWp08OwnerAnchor,
  checkWp08OwnerPrefix,
  queryWp08OwnerAdmission,
} from '../../src/release-wp08-owner-admission';
import { wp08OwnerAnchor, wp08OwnerRole } from '../../src/release-wp08-owner-pins';
import { migrateJournalThrough } from '../journal-prefix.support';
import {
  withCapabilityDatabase,
  withForeignOwnerCluster,
} from './release-foreign-owner-cluster.fixture';
import { scratchServerMissing, type ScratchClient } from './scratch-database';

const ledgerMismatch = 'PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT';
const unadmitted = 'PUBLIC_FOREIGN_OWNER_UNADMITTED';

async function observe(connection: Pick<ScratchClient, 'unsafe'> | MigrationExecutionSql) {
  const session = connection as MigrationExecutionSql;
  const [{ pid }] = await session<{ pid: number }[]>`select pg_backend_pid() as pid`;
  return observeReleasePublicSchema(session, pid);
}

function refuseDrift(client: ScratchClient, statement: string, code: string) {
  return assert.rejects(
    client.begin(async transaction => {
      await transaction.unsafe(statement);
      const { wp08 } = await observe(transaction);
      checkWp08OwnerPrefix(wp08, wp08OwnerAnchor.idx + 1);
    }),
    { message: code }
  );
}

test('WP-08 owner admission binds the exact journal entry', () => {
  const folder = resolve('drizzle');
  const { entries } = readReleaseJournal(folder, resolve(folder, 'contract-phases.json'), {
    candidateRoot: folder,
    policyRoot: folder,
  });
  assert.doesNotThrow(() => checkWp08OwnerAnchor(entries));
  const otherHash = entries.map(entry =>
    entry.idx === wp08OwnerAnchor.idx ? { ...entry, hash: '0'.repeat(64) } : entry
  );
  assert.throws(() => checkWp08OwnerAnchor(otherHash), { message: ledgerMismatch });
  assert.throws(() => checkWp08OwnerPrefix(12, wp08OwnerAnchor.idx), { message: ledgerMismatch });
});

test('PG17.12 checks WP-08 owner counts, dependencies and routine authority', async t => {
  const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY');
  if (missing) return t.skip(missing);

  const dir = resolve('drizzle');
  await withForeignOwnerCluster(async () => {
    await withCapabilityDatabase(
      { t, dir },
      async client => {
        await client`alter schema public owner to current_user`;
        await migrateJournalThrough(client, dir, '0124_wp14_membership_renewal_notices');
        assert.deepEqual(await observe(client), { wp12: 7, wp08: 0, k1: 0 });
        await migrateJournalThrough(client, dir, wp08OwnerAnchor.tag);
        await t.test('only release observation accepts zero WP-08 memberships', async () => {
          const session = await client.reserve();
          try {
            const [row] = await session`
              SELECT count(*)::int AS memberships FROM pg_catalog.pg_auth_members
              WHERE roleid = ${wp08OwnerRole}::regrole`;
            assert.equal(row.memberships, 0);
            assert.deepEqual(await observe(session), { wp12: 7, wp08: 12, k1: 0 });
            const [reset] = await queryWp08OwnerAdmission(session);
            assert.equal(reset.wp08_role_rejected, true);
          } finally {
            session.release();
          }
        });

        const routine = 'public.wp08_cash_close_policy(text)';
        await refuseDrift(client, `drop function ${routine}`, ledgerMismatch);
        await refuseDrift(client, `alter function ${routine} owner to current_user`, unadmitted);
        await refuseDrift(
          client,
          `alter function ${routine} stable`,
          'PUBLIC_FOREIGN_OWNER_DEFINITION_MISMATCH'
        );
        await refuseDrift(client, `grant execute on function ${routine} to public`, unadmitted);
        await refuseDrift(
          client,
          `alter role ${wp08OwnerRole} login`,
          'PUBLIC_FOREIGN_OWNER_ROLE_POSTURE'
        );
        assert.deepEqual(await observe(client), { wp12: 7, wp08: 12, k1: 0 });
      },
      [wp08OwnerRole]
    );
  });
});
