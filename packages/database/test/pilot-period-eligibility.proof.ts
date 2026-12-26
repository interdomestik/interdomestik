import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { ids, withK1Login } from './k1-role-writer.fixture';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  issueScope,
  officeCast,
  seedOffice,
  withOfficeLogin,
} from './office-registration.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const byText = (a: string, b: string) => a.localeCompare(b);
const checkFile = new URL('../../../docs/release/pilot-period-eligibility.sql', import.meta.url);

test('WP-10 trigger (c) names an imported period without its approved record, and no other', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  const check = await readFile(checkFile, 'utf8');

  await withScratchDatabase(
    'pilot_periods',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const cast = officeCast(await seedOffice(admin));
      const found = async () => (await admin.unsafe(check)).map(row => row.period_id);
      await withOfficeLogin(admin, url, 'scope_issuer', issuer =>
        withOfficeLogin(admin, url, 'call', async call => {
          await approveIdentityClass(admin);
          await attestOperators(issuer);
          const { registration } = await issueScope(admin, issuer);
          await advanceTo(admin, call, cast, registration, 'registered');
        })
      );
      // Without cause: the period that the approved registration opened.
      const [approved] = await admin`SELECT id, member_user_id FROM membership_periods`;
      assert.ok(approved);
      assert.deepEqual(await found(), []);

      // With cause: a period of today that no approved record opened. Its past twin gives no access.
      const [stray, past] = [randomUUID(), randomUUID()];
      await admin`INSERT INTO membership_periods (id, tenant_id, member_user_id, starts_on, ends_before)
        VALUES (${stray}, ${ids.pilot}, ${ids.member}, current_date - 1, current_date + 30),
          (${past}, ${ids.pilot}, ${ids.member}, current_date - 90, current_date - 30)`;
      assert.deepEqual(await found(), [stray]);

      // With cause: the approval of the list is withdrawn later.
      await admin`INSERT INTO membership_prior_paid_list_revisions (tenant_id, legal_entity_id, list_id,
          origin, digest, revision, event_kind, predecessor_revision, actor_user_id, occurred_at, reason_code)
        SELECT tenant_id, legal_entity_id, list_id, origin, digest, 2, 'revoked', 1, actor_user_id, now(), 'synthetic'
        FROM membership_prior_paid_list_revisions WHERE revision = 1`;
      assert.deepEqual((await found()).sort(byText), [stray, approved.id].sort(byText));

      await withK1Login(admin, url, 'runtime', async runtime => {
        // The application's connection can never report a false pass: it is refused.
        await assert.rejects(runtime.unsafe(check), { code: '42501' });
      });
    },
    { maxConnections: 3 }
  );
});
