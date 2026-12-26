// The end of the procedure: nothing of the person is left, nothing new came in, and a file that
// somebody else holds is not deleted. Each removal comes from the statements and the register.
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import {
  erase,
  eraseRows,
  filesToDelete,
  forgottenColumns,
  open,
  ownRows,
  rowsNaming,
  run,
  undone,
} from './privacy-procedure.fixture';
import { register, removals } from './privacy-register.fixture';
import { citedPath } from './privacy-rights-case.fixture';
import { caseRows, insertRows, neighbour, subject, tenant } from './privacy-rights.fixture';
import { agent, branch, type Row } from './privacy-rights-persons.fixture';

const uploads = `pii/tenants/${tenant}/claims/${subject.user}`;
const now = new Date().toISOString();

const policyOfNeighbour = (id: string, path: string): [string, Row][] => [
  ['policies', { id, tenant_id: tenant, user_id: neighbour.user, file_url: path }],
];
const contact = { tenant_id: tenant, agent_id: agent, email: subject.email.toUpperCase() };

/** One row of each kind that other people can store while the operator works. */
const late: [string, [string, Row][]][] = [
  [
    'documents',
    [
      [
        'documents',
        {
          id: 'late',
          tenant_id: tenant,
          entity_type: 'claim',
          entity_id: subject.case,
          file_name: 'late.pdf',
          mime_type: 'application/pdf',
          file_size: 1,
          storage_path: 'late/late.pdf',
          uploaded_by: neighbour.user,
        },
      ],
    ],
  ],
  [
    'member_leads',
    [
      [
        'member_leads',
        {
          ...contact,
          id: 'late',
          branch_id: branch,
          first_name: 'Late',
          last_name: 'Late',
          phone: '1',
          status: 'new',
          consent_notice_version: 'v1',
          consent_captured_at: now,
          capture_channel: 'public_form',
          updated_at: now,
        },
      ],
    ],
  ],
  ['crm_leads', [['crm_leads', { ...contact, id: 'late', type: 'individual', stage: 'new' }]]],
  [
    'lead_downloads',
    [
      [
        'lead_downloads',
        { id: 'late', tenant_id: tenant, email: subject.email, resource_code: 'guide' },
      ],
    ],
  ],
  ['claim that is new', caseRows({ ...subject, case: 'late' }).slice(0, 1)],
  ['claim_messages', caseRows(subject).filter(([table]) => table === 'claim_messages')],
];

/** The work ends well, and then the last check refuses the commit with this message. */
const stops = (
  admin: postgres.Sql,
  message: RegExp,
  work: (tx: postgres.TransactionSql) => Promise<void>
) =>
  assert.rejects(
    admin.begin(async tx => {
      await work(tx);
      await run(tx, 'last-check');
      throw new Error('The last check let it pass');
    }),
    { message }
  );

export async function proveTheLastCheck(t: TestContext, admin: postgres.Sql) {
  await t.test('stops at a new row of the person that the erasing transaction sees', async () => {
    await runSequentially(late, async ([kind, rows]) => {
      const message = new RegExp(String.raw`still there or new: ${kind} \(1\)\. Start again`, 'u');
      await stops(admin, message, async tx => {
        await erase(tx, subject.case);
        await filesToDelete(tx);
        await insertRows(
          tx,
          rows.map(([table, row]) => [table, { ...row, id: 'late' }])
        );
      });
    });
  });

  await t.test('stops for a document that came between the list and its erasure', async () => {
    await stops(admin, /new: documents \(1\)/u, async tx => {
      await tx.unsafe(open({ CASE_IDS: subject.case }));
      await run(tx, 'stop');
      await insertRows(tx, late[0][1]);
      await eraseRows(tx);
      await filesToDelete(tx);
    });
  });

  await t.test(
    "keeps a file that a neighbour's policy names, before and after the commit",
    async () => {
      const [first, second] = [`${uploads}/b.pdf`, `${uploads}/unassigned/lost.pdf`];
      await undone(admin, async tx => {
        await tx`insert into storage.objects values ('claim-evidence', ${second})`;
        await tx.unsafe(open({ CASE_IDS: subject.case }));
        await run(tx, 'stop');
        await insertRows(tx, policyOfNeighbour('late-1', first));
        await eraseRows(tx);
        const files = await filesToDelete(tx);
        assert.equal(files.length, 3);
        assert.ok(files.includes(second), 'the upload without a row is not on the list');
        assert.ok(!files.includes(first), 'the neighbour would lose a file');
        const stay = await run<{ path: string; because: string }>(tx, 'files-that-stay');
        assert.deepEqual(
          new Map(stay.map(({ path, because }) => [path, because])),
          new Map([
            [first, 'policy'],
            [citedPath(subject), 'authority'],
          ])
        );
        await run(tx, 'last-check');

        // From here on the erasure is stored, and somebody names a listed file.
        await insertRows(tx, policyOfNeighbour('late-2', second));
        await tx`insert into storage.objects select 'claim-evidence', path
        from unnest(${files.filter(path => path !== second)}::text[]) path`;
        await run(tx, 'path-holders');
        // One result for each statement of the block; the last statement answers.
        const results = await run<{ path: string; answer: string }[]>(tx, 'file-check', files);
        const answers = [...(results.at(-1) ?? [])];
        assert.deepEqual(
          new Map(answers.map(({ path, answer }) => [path, answer])),
          new Map(files.map(path => [path, path === second ? 'stays: policy' : 'delete']))
        );
      });
    }
  );

  await t.test(
    'each column of the erased list, removed once from the statements, turns both checks red',
    async () => {
      const all = removals();
      const tried = new Set(all.map(({ table, column }) => `${table}.${column}`));
      const wanted = Object.entries(register).flatMap(([table, { erased }]) =>
        erased.map(column => `${table}.${column}`)
      );
      assert.deepEqual(tried, new Set(wanted));
      t.diagnostic(`${all.length} removals from the statements`);
      // Block 4 stops for every person of this table; the check of the register covers its columns.
      const possible = all.filter(({ table }) => table !== 'office_registrations');
      await runSequentially(possible, async ({ table, column, statement, rest }) => {
        const name = `${table}.${column}`;
        await stops(admin, new RegExp(`still there or new: ${table}[ (]`, 'u'), async tx => {
          const before = ownRows(await rowsNaming(tx, subject, table));
          await erase(tx, subject.case, {}, sql => sql.replace(statement, () => rest));
          const after = ownRows(await rowsNaming(tx, subject, table));
          const [found, ...more] = forgottenColumns(before, after);
          assert.match(
            found ?? 'nothing',
            new RegExp(String.raw`^${table}\.${column}: not `, 'u'),
            name
          );
          assert.deepEqual(more, [], name);
          await filesToDelete(tx);
        });
      });
    }
  );
}
