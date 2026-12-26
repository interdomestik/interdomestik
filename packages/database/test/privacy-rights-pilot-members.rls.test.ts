// A rehearsal of the statements for the two kinds of member of the pilot, made by createPilotAccounts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { createPilotAccounts, type CreatedAccount } from './pilot-accounts.fixture';
import { erase, filesToDelete, open, run, search, undone } from './privacy-procedure.fixture';
import { createStorage } from './privacy-rights-persons.fixture';
import { procedureBlock } from './privacy-rights.fixture';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

test('rehearsal: the statements run for an imported member and stop at an office member', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase('privacy_pilot', async (admin, _, url) => {
    await migrateJournal(admin, migrations);
    await createStorage(admin);
    const [office, imported] = await createPilotAccounts(admin, url);
    const requestOf = async ({ tenant, email }: CreatedAccount) => {
      const [{ id }] = await admin<{ id: string }[]>`select id from "user" where email = ${email}`;
      return { TENANT_ID: tenant, EMAIL: email, USER_ID: id };
    };

    await t.test('office member: e-mail update fails, export runs, block 4 stops', async () => {
      const values = await requestOf(office);
      await assert.rejects(
        admin.begin(
          tx => tx`update "user" set email = 'x@erased.invalid' where id = ${values.USER_ID}`
        ),
        /Identity unavailable/u
      );
      await undone(admin, async tx => {
        await tx.unsafe(open(values));
        const parts = await tx.unsafe<{ part: string }[]>(procedureBlock('export'));
        const names = new Set(parts.map(({ part }) => part));
        for (const part of ['account', 'membership_periods', 'office_registration']) {
          assert.ok(names.has(part), `the copy misses ${part}`);
        }
      });
      await assert.rejects(
        admin.begin(tx => erase(tx, '', values)),
        /STOP: the office registered this person/u
      );
    });

    await t.test('imported member: period stops; once ended, name and e-mail change', async () => {
      const values = await requestOf(imported);
      const { TENANT_ID, USER_ID } = values;
      await admin`update "user" set name = 'Synthetic Importedperson' where id = ${USER_ID}`;
      await admin`insert into membership_periods (id, tenant_id, member_user_id, starts_on, ends_before)
        values (gen_random_uuid(), ${TENANT_ID}, ${USER_ID}, current_date - 100, current_date + 100)`;
      await assert.rejects(
        admin.begin(tx => erase(tx, '', values)),
        /a membership period still runs/u
      );
      await admin`update membership_periods set ends_before = current_date - 1
        where member_user_id = ${USER_ID}`;
      await admin.begin(async tx => {
        await erase(tx, '', values);
        assert.deepEqual(await search(tx), []);
        assert.deepEqual(await filesToDelete(tx), []);
        await run(tx, 'last-check');
      });
      const [person] = await admin`select name, email from "user" where id = ${USER_ID}`;
      assert.deepEqual(
        { ...person },
        { name: '[erased]', email: `erased+${USER_ID}@erased.invalid` }
      );
    });
  });
});
