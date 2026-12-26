// Where the procedure once took a row, a file or a value of somebody else, or forgot one of the person.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { runSequentially } from './in-order';
import {
  erase,
  forgottenColumns,
  open,
  rowsNaming,
  sharedOnly,
  undone,
} from './privacy-procedure.fixture';
import { citedPath } from './privacy-rights-case.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';
import { neighbour, procedureBlock, subject, tenant } from './privacy-rights.fixture';

export async function provePersonalBoundaries(t: TestContext, admin: postgres.Sql, url: URL) {
  await t.test('stops at the first statement without the synthetic setting', async () => {
    // Nothing stands before the guard, so in the aborted transaction nothing is read or changed.
    assert.match(
      procedureBlock('open'),
      /^begin;\ndo \$\$\nbegin\n {2}if current_setting\('privacy\.synthetic_only', true\) is distinct from 'yes' then\n/u
    );
    const before = await rowsNaming(admin, subject);
    await runSequentially([null, '', 'no'], async setting => {
      await assert.rejects(
        admin.begin(tx => tx.unsafe(open({}, setting))),
        /has not set privacy\.synthetic_only/u
      );
    });
    assert.deepEqual(await rowsNaming(admin, subject), before);
  });

  await t.test(
    'prints no seeded name, e-mail or phone in the results of these blocks',
    async () => {
      await undone(admin, async tx => {
        const blocks = [
          open({ CASE_IDS: subject.case }),
          procedureBlock('stop'),
          procedureBlock('erase-account'),
          procedureBlock('erase-cases'),
          procedureBlock('record'),
          procedureBlock('search'),
          procedureBlock('path-holders'),
          procedureBlock('files-to-delete'),
          procedureBlock('files-that-stay'),
        ];
        const printed: unknown[] = [];
        await runSequentially(blocks, async block => {
          printed.push(...(await tx.unsafe(block)));
        });
        const text = JSON.stringify(printed);
        assert.ok(text.includes(subject.user), 'the results were not read');
        for (const value of [subject.name, subject.email, subject.phone]) {
          assert.ok(!text.includes(value), `a statement prints ${value}`);
        }
      });
    }
  );

  await t.test('holds back four changes of owner or e-mail while block 1 is open', async () => {
    const { user } = subject;
    const changes = [
      `update "user" set email = 'moved@example.invalid' where id = '${user}'`,
      `update member_leads set converted_user_id = '${neighbour.user}' where id = '${user}-lead'`,
      `update crm_leads set email = '${neighbour.email}' where id = '${user}-crm'`,
      `update claim set "userId" = '${neighbour.user}' where id = '${subject.case}'`,
    ];
    await undone(admin, async tx => {
      await tx.unsafe(open());
      await withDisposableClient(url.href, { applicationName: 'privacy_owner' }, async other => {
        await runSequentially(changes, async change => {
          await assert.rejects(
            other.begin(async second => {
              await second`set local lock_timeout = '300ms'`;
              await second.unsafe(change);
            }),
            { code: '55P03' },
            change
          );
        });
      });
    });
  });

  await t.test("gives the neighbour the own rows that stand on the subject's account", async () => {
    const values = { USER_ID: neighbour.user, EMAIL: neighbour.email };
    await undone(admin, async tx => {
      await tx.unsafe(open(values));
      const parts = await tx.unsafe<{ part: string; records: Record<string, unknown>[] }[]>(
        procedureBlock('export')
      );
      const family = parts.find(({ part }) => part === 'family_members')?.records ?? [];
      assert.deepEqual(
        new Set(family.map(({ name, ownEntry }) => `${name} ${ownEntry}`)),
        new Set([`${neighbour.name} true`, 'null false'])
      );
      const text = JSON.stringify(parts);
      assert.ok(text.includes(`${sharedPrefix}lead`), 'the copy misses the converted lead');
      for (const other of [subject.name, subject.user]) {
        assert.ok(!text.includes(other), `the copy holds ${other}`);
      }
    });
    await undone(admin, async tx => {
      const before = sharedOnly(await rowsNaming(tx, neighbour));
      assert.ok(before.membership_family_members);
      await erase(tx, neighbour.case, values);
      const after = sharedOnly(await rowsNaming(tx, neighbour));
      assert.equal(after.membership_family_members, undefined);
      assert.deepEqual(forgottenColumns({ member_leads: before.member_leads }, after), []);
    });
  });

  await t.test('finds the files without a row, in an erasure only of approved cases', async () => {
    const folder = (id: string, of = tenant) => `pii/tenants/${of}/claims/${id}`;
    const lost = [
      `${folder(subject.case)}/lost.pdf`,
      `${folder(subject.user)}/unassigned/lost-1.pdf`,
      `pii/tenants/${tenant}/policies/${subject.user}/lost.pdf`,
    ];
    const names = [
      ...lost,
      citedPath(subject),
      `${folder(neighbour.case)}/lost.pdf`,
      // A case, an uploader and an entity that only share an id with the person.
      `${folder(subject.user)}/lost.pdf`,
      `${folder(subject.case)}/unassigned/lost-2.pdf`,
      `${folder(subject.user, 'another-tenant')}/unassigned/lost-3.pdf`,
    ];
    await undone(admin, async tx => {
      await runSequentially(names, async name => {
        await tx`insert into storage.objects values ('claim-evidence', ${name})`;
      });
      const found = async () => {
        const files = await tx.unsafe<{ name: string }[]>(procedureBlock('files-without-row'));
        return new Set(files.map(({ name }) => name));
      };
      await tx.unsafe(open());
      assert.deepEqual(await found(), new Set(lost));
      await tx.unsafe(procedureBlock('stop'));
      assert.deepEqual(await found(), new Set(lost.slice(1)));
    });
  });
}
