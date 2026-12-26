// Cases for the end of the procedure, on synthetic rows: the late rows, the two policy paths and
// the parsed column removals named below.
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
import { register, removals, type Removal } from './privacy-register.fixture';
import { citedPath } from './privacy-rights-case.fixture';
import { caseRows, insertRows, neighbour, subject, tenant } from './privacy-rights.fixture';
import { agent, branch, type Row } from './privacy-rights-persons.fixture';

const uploads = `pii/tenants/${tenant}/claims/${subject.user}`;
const now = new Date().toISOString();

const policyOfNeighbour = (id: string, path: string): [string, Row][] => [
  ['policies', { id, tenant_id: tenant, user_id: neighbour.user, file_url: path }],
];
const contact = { tenant_id: tenant, agent_id: agent, email: subject.email.toUpperCase() };

/** Rows of the six kinds below, which a case inserts late. */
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

/** Runs the work; last-check then has to raise this message. */
const stops = (
  admin: postgres.Sql,
  matches: (message: string) => boolean,
  work: (tx: postgres.TransactionSql) => Promise<void>
) =>
  assert.rejects(
    admin.begin(async tx => {
      await work(tx);
      await run(tx, 'last-check');
      throw new Error('The last check let it pass');
    }),
    (error: unknown) =>
      typeof error === 'object' &&
      error !== null &&
      'message' in error &&
      typeof error.message === 'string' &&
      matches(error.message)
  );

const lateRowMessage = (message: string, kind: string) =>
  message.includes(`still there or new: ${kind} (1). Start again`);

const removalMessage = (message: string, table: string) =>
  message.includes(`still there or new: ${table} `) ||
  message.includes(`still there or new: ${table}(`);

const forgottenColumnMessage = (message: string, table: string, column: string) =>
  message.startsWith(`${table}.${column}: not `);

async function checkRemovedAssignment(
  tx: postgres.TransactionSql,
  { table, column, statement, rest }: Removal
) {
  const name = `${table}.${column}`;
  const before = ownRows(await rowsNaming(tx, subject, table));
  await erase(tx, subject.case, {}, sql => sql.replace(statement, () => rest));
  const after = ownRows(await rowsNaming(tx, subject, table));
  const [found, ...more] = forgottenColumns(before, after);
  assert.ok(forgottenColumnMessage(found ?? 'nothing', table, column), name);
  assert.deepEqual(more, [], name);
  await filesToDelete(tx);
}

export async function proveTheLastCheck(t: TestContext, admin: postgres.Sql) {
  await t.test('stops at late rows of six listed kinds in the erasing transaction', async () => {
    await runSequentially(late, async ([kind, rows]) => {
      await stops(
        admin,
        message => lateRowMessage(message, kind),
        async tx => {
          await erase(tx, subject.case);
          await filesToDelete(tx);
          await insertRows(
            tx,
            rows.map(([table, row]) => [table, { ...row, id: 'late' }])
          );
        }
      );
    });
  });

  await t.test('stops for a late document inserted between block 4 and block 5', async () => {
    await stops(
      admin,
      message => /new: documents \(1\)/u.test(message),
      async tx => {
        await tx.unsafe(open({ CASE_IDS: subject.case }));
        await run(tx, 'stop');
        await insertRows(tx, late[0][1]);
        await eraseRows(tx);
        await filesToDelete(tx);
      }
    );
  });

  await t.test('b.pdf stays off the delete list; lost.pdf named later says stays', async () => {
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

      // Nothing is committed: the statements for after the commit run in the same transaction.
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
  });

  await t.test('parsed removals outside office_registrations turn both checks red', async () => {
    const all = removals();
    const tried = new Set(all.map(({ table, column }) => `${table}.${column}`));
    const wanted = Object.entries(register).flatMap(([table, { erased }]) =>
      erased.map(column => `${table}.${column}`)
    );
    assert.deepEqual(tried, new Set(wanted));
    // Block 4 stops for a person with an office_registrations row, so these removals are not
    // tried: this case does not notice a statement there that keeps a value.
    const possible = all.filter(({ table }) => table !== 'office_registrations');
    t.diagnostic(`${possible.length} of ${all.length} removals from the statements are tried`);
    await runSequentially(possible, removal =>
      stops(
        admin,
        message => removalMessage(message, removal.table),
        tx => checkRemovedAssignment(tx, removal)
      )
    );
  });
}
