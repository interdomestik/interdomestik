import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectSponsorCheckpoint,
  sponsorCheckpointGrants,
  sponsorRuntimeRole,
  verifySponsorCheckpoint,
} from '../../src/release-sponsor-checkpoint';
import { migrateJournalBeforeNotificationDeliveries } from '../journal-prefix.support';
import { withReleaseInspection } from '../release-inspection.test-support';
import {
  migrationsFolder,
  stageJournal,
  withGrantsRole,
  withGrantsScratch,
} from './wp16-1-runtime-grants.test-support';

test('WP-16.1 checks the PostgreSQL runtime grant checkpoint preflight', async t => {
  await withGrantsRole(t, async () => {
    await t.test(
      'withholding one column fails preflight and the original 0105 predicate',
      async () => {
        await withGrantsScratch(client => stageJournal(client, 'missing'));
      }
    );
    await t.test('a broad legacy UPDATE fails the exact 0104 checkpoint', async () => {
      await withGrantsScratch(async client => {
        await migrateJournalBeforeNotificationDeliveries(client, migrationsFolder);
        for (const [relation, column] of sponsorCheckpointGrants) {
          await client`grant update (${client(column)}) on public.${client(relation)} to ${client(sponsorRuntimeRole)}`;
        }
        const [{ role }] = await client<{ role: string }[]>`select current_user as role`;
        verifySponsorCheckpoint(
          await withReleaseInspection(client, inspectSponsorCheckpoint),
          role
        );
        await client`grant update on public.claim to ${client(sponsorRuntimeRole)}`;
        const wide = await withReleaseInspection(client, inspectSponsorCheckpoint);
        assert.throws(() => verifySponsorCheckpoint(wide, role), /public\.claim\./u);
      });
    });
  });
});
