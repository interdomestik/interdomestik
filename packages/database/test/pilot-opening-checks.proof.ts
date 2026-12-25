import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids, otherBound, roleCommand, seedK1, withK1Login } from './k1-role-writer.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const checksFile = new URL('../../../docs/release/pilot-opening-checks.sql', import.meta.url);
const byText = (a: string, b: string) => a.localeCompare(b);
const outsideTheFive = ['super_admin', 'admin', 'global_support', 'auditor', 'promoter', 'user'];

/** The findings for the approved pilot tenant and branch, whatever the database itself says. */
const findings = async (
  admin: postgres.Sql,
  checks: string,
  pilot: [string | null, string | null] = [ids.pilot, ids.branch]
) => (await admin.unsafe(checks, pilot)).map(row => `${row.check} ${row.user_id}`).sort(byText);

test('WP-10 opening queries, and only the five pilot roles once the binding is armed', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  const checks = await readFile(checksFile, 'utf8');

  await withScratchDatabase('k1_opening', async (admin, _, url) => {
    await migrateJournal(admin, migrations);
    await seedK1(admin);
    const failed = () => findings(admin, checks);

    assert.deepEqual(await failed(), ['pilot_roles_not_armed null']);

    const pending = [ids.member, ids.foreign];
    await admin`UPDATE "user" SET tenant_classification_pending = true WHERE id IN ${admin(pending)}`;
    assert.deepEqual(
      await failed(),
      [...pending.map(id => `classification_pending ${id}`), 'pilot_roles_not_armed null'].sort(
        byText
      )
    );
    await withK1Login(admin, url, 'runtime', async runtime => {
      // The application's connection can never report a false pass: it is refused.
      await assert.rejects(runtime.unsafe(checks, [ids.pilot, ids.branch]), { code: '42501' });
    });
    await admin`UPDATE "user" SET tenant_classification_pending = false WHERE id IN ${admin(pending)}`;

    await admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
    assert.deepEqual(await failed(), []);

    // Armed, no legacy statement can write a pilot role, not even as the database owner, and the
    // one writer that is left refuses every role outside the five.
    await withK1Login(admin, url, 'role_call', async command => {
      await runSequentially(outsideTheFive, async role => {
        await assert.rejects(
          admin`UPDATE "user" SET role = ${role} WHERE id = ${ids.member}`,
          { code: 'PK101' },
          `user.role ${role}`
        );
        await assert.rejects(
          admin`INSERT INTO user_roles (id, tenant_id, user_id, role)
            VALUES (${'opening-' + role}, ${ids.pilot}, ${ids.member}, ${role})`,
          { code: 'PK101' },
          `user_roles.role ${role}`
        );
        await assert.rejects(
          roleCommand(command, { role, branch: null }),
          { code: 'PK103' },
          `writer ${role}`
        );
      });
      // Positive control: the same writer grants one of the five.
      assert.equal(await roleCommand(command), true);
    });
    assert.deepEqual(await failed(), []);
  });
});

test('WP-10 opening queries refuse a binding that is not the approved pilot', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  const checks = await readFile(checksFile, 'utf8');

  await withScratchDatabase('k1_wrong_pilot', async admin => {
    await migrateJournal(admin, migrations);
    // The other tenant holds the five roles and the binding; the approved pilot keeps the rest.
    await seedK1(admin, otherBound);
    await admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.other}, ${ids.foreignBranch})`;
    const wrongRoles = [ids.foreign, ids.operator].map(id => `role_outside_the_five ${id}`);
    const wrongBinding = ['binding_of_another_pilot null', 'pilot_roles_not_armed null'];
    assert.deepEqual(await findings(admin, checks), [...wrongBinding, ...wrongRoles].sort(byText));

    // The right tenant with another branch, and a parameter that was left empty.
    assert.deepEqual(await findings(admin, checks, [ids.other, ids.branch]), wrongBinding);
    assert.deepEqual(await findings(admin, checks, [ids.other, null]), wrongBinding);
    assert.deepEqual(await findings(admin, checks, [ids.other, ids.foreignBranch]), []);

    // The table admits one row. Without its key and its triggers a second binding is a finding.
    await admin`ALTER TABLE pilot_role_binding DISABLE TRIGGER ALL`;
    await admin`ALTER TABLE pilot_role_binding DROP CONSTRAINT pilot_role_binding_pkey`;
    await admin`INSERT INTO pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
    assert.deepEqual(await findings(admin, checks, [ids.other, ids.foreignBranch]), [
      'binding_of_another_pilot null',
      'more_than_one_binding null',
    ]);
  });
});
