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
  ownRows,
  rowsNaming,
  search,
  sharedOnly,
  undone,
} from './privacy-procedure.fixture';
import { citedPath } from './privacy-rights-case.fixture';
import { sharedPrefix } from './privacy-rights-shared.fixture';
import { neighbour, procedureBlock, subject, tenant } from './privacy-rights.fixture';

export async function provePersonalBoundaries(t: TestContext, admin: postgres.Sql, url: URL) {
  await t.test('prints no value of the person outside the copy', async () => {
    await undone(admin, async tx => {
      const blocks = [
        open({ CASE_IDS: subject.case }),
        procedureBlock('stop'),
        procedureBlock('erase-account'),
        procedureBlock('erase-cases'),
        procedureBlock('record'),
        procedureBlock('search'),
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
  });

  await t.test('holds what block 1 chose until the end', async () => {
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

  await t.test('serves the person whom a row of somebody else describes', async () => {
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

  await t.test('keeps a file by its path, whichever row put it on the list', async () => {
    const elsewhere = `pii/tenants/${tenant}/claims/${subject.user}/b.pdf`;
    await undone(admin, async tx => {
      await tx`update policies set file_url = ${elsewhere} where user_id = ${neighbour.user}`;
      await tx.unsafe(open({ CASE_IDS: subject.case }));
      await tx.unsafe(procedureBlock('stop'));
      const files = await tx.unsafe<{ path: string }[]>(procedureBlock('files-to-delete'));
      const paths = files.map(({ path }) => path);
      assert.equal(paths.length, 2);
      assert.ok(!paths.includes(citedPath(subject)), 'the cited evidence would be destroyed');
      assert.ok(!paths.includes(elsewhere), 'the neighbour would lose a file');
      const stay = await tx.unsafe<{ path: string; because: string }[]>(
        procedureBlock('files-that-stay')
      );
      assert.deepEqual(
        stay.map(row => ({ ...row })),
        [
          { path: citedPath(subject), because: 'authority' },
          { path: elsewhere, because: 'policy of another account' },
        ]
      );
    });
  });

  await t.test('reports a document that was added after the list of files', async () => {
    const late = `insert into documents (id, tenant_id, entity_type, entity_id, file_name, mime_type,
        file_size, storage_path, uploaded_by)
      values ('late', '${tenant}', 'claim', '${subject.case}', 'late.pdf', 'application/pdf', 1,
        'late/late.pdf', '${neighbour.user}');`;
    await undone(admin, async tx => {
      await erase(tx, subject.case, {}, sql => `${late}\n${sql}`);
      const found = await search(tx);
      assert.ok(found.includes('documents.file not on the list'), found.join());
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
      await tx`create schema if not exists storage`;
      await tx`create table storage.objects (bucket_id text, name text)`;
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

  await t.test('a forgotten column turns the comparison red', async () => {
    const forgotten: [string, string, string][] = [
      ["last_name = '[erased]'", 'last_name = t.last_name', 'member_leads.last_name'],
      ['user_agent = null', 'user_agent = t.user_agent', 'document_access_log.user_agent'],
      ['full_name = null, ', '', 'crm_leads.full_name'],
      ['marketing_opt_in = false, ', '', 'user.marketing_opt_in'],
      [
        'residence_country = null, referral_code = null',
        'residence_country = null',
        'user.referral_code',
      ],
    ];
    await runSequentially(forgotten, async ([statement, mistake, column]) => {
      await undone(admin, async tx => {
        const before = ownRows(await rowsNaming(tx, subject));
        await erase(tx, subject.case, {}, sql => {
          assert.ok(sql.includes(statement), statement);
          return sql.replace(statement, mistake);
        });
        const after = ownRows(await rowsNaming(tx, subject));
        assert.deepEqual(forgottenColumns(before, after), [`${column}: not erased`]);
      });
    });
  });
}
