// Rehearses the written procedure (docs/runbooks/privacy-rights-requests.md) on a scratch database:
// the statements are read from the document, so the text a person follows is the text under test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import {
  neighbour,
  procedureBlock,
  rowsNaming,
  seedPrivacyRights,
  subject,
  tenant,
} from './privacy-rights.fixture';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const undo = new Error('Undo this rehearsal');

type Tx = postgres.TransactionSql;
type Leftover = Readonly<{ table_name: string; column_name: string }>;

const request = {
  REQUEST_ID: 'synthetic-request-1',
  TENANT_ID: tenant,
  USER_ID: subject.user,
  EMAIL: subject.email,
};

/** The document opens its own transaction; here the test's transaction takes its place. */
const open = (values: Partial<typeof request> = {}) =>
  procedureBlock('open', { ...request, ...values }).replace(/^begin;\n/u, '');

const erase = async (tx: Tx, cases: string) => {
  await tx.unsafe(open());
  await tx.unsafe(procedureBlock('stop', { CASE_IDS: cases }));
  await tx.unsafe(procedureBlock('erase-account'));
  await tx.unsafe(procedureBlock('erase-cases'));
  await tx.unsafe(procedureBlock('record'));
};

const search = async (tx: Tx) => {
  await tx.unsafe(procedureBlock('search'));
  const rows = await tx<
    Leftover[]
  >`select table_name, column_name from privacy_leftover order by 1, 2`;
  return rows.map(({ table_name, column_name }) => `${table_name}.${column_name}`);
};

async function undone(admin: postgres.Sql, work: (tx: Tx) => Promise<void>) {
  await assert.rejects(
    admin.begin(async tx => {
      await work(tx);
      throw undo;
    }),
    error => error === undo
  );
}

test('the written privacy procedure exports and erases one person and nobody else', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase('privacy_rights', async admin => {
    await migrateJournal(admin, migrations);
    await seedPrivacyRights(admin);

    await t.test('stops when the request does not name one member', async () => {
      const wrong: [Partial<typeof request>, RegExp][] = [
        [{ EMAIL: neighbour.email }, /do not name one person/u],
        [{ TENANT_ID: 'another-tenant' }, /do not name one person/u],
        [{ REQUEST_ID: '' }, /has no number/u],
        [
          { USER_ID: 'privacy-test-staff', EMAIL: 'privacy-test-staff@example.invalid' },
          /needs its own decision/u,
        ],
      ];
      await runSequentially(wrong, async ([values, message]) => {
        await assert.rejects(
          admin.begin(tx => tx.unsafe(open(values))),
          message
        );
      });
    });

    await t.test('stops an erasure while something is still running', async () => {
      const running: [string, RegExp][] = [
        [
          `update claim set case_lifecycle_state = 'evaluation', recovery_lifecycle_state = 'not_started'
            where id = '${subject.case}'`,
          /has an open case/u,
        ],
        [
          `update subscriptions set status = 'active' where user_id = '${subject.user}'`,
          /membership has not ended/u,
        ],
        [
          `update support_handoffs set closed_at = null where member_id = '${subject.user}'`,
          /help request is still open/u,
        ],
      ];
      await runSequentially(running, async ([change, message]) => {
        await assert.rejects(
          admin.begin(async tx => {
            await tx.unsafe(change);
            await erase(tx, '');
          }),
          message
        );
      });
      await assert.rejects(
        admin.begin(tx => erase(tx, neighbour.case)),
        /not a closed case of this person/u
      );
    });

    await t.test('exports the person without secrets or other persons', async () => {
      await undone(admin, async tx => {
        await tx.unsafe(open());
        const before = await rowsNaming(tx, subject);
        const parts = await tx.unsafe<{ part: string; records: unknown[] }[]>(
          procedureBlock('export')
        );
        const text = JSON.stringify(parts);
        assert.ok(parts.length > 25, `expected most parts to be filled, got ${parts.length}`);
        for (const expected of [subject.name, subject.email, subject.phone, subject.case]) {
          assert.ok(text.includes(expected), `the export misses ${expected}`);
        }
        for (const secret of ['synthetic-hash', '-qr', '-token', 'p256dh', '-tracking']) {
          assert.ok(!text.includes(secret), `the export holds ${secret}`);
        }
        for (const other of [
          neighbour.user,
          neighbour.name,
          neighbour.email,
          'privacy-test-staff',
        ]) {
          assert.ok(!text.includes(other), `the export holds ${other}`);
        }
        assert.deepEqual(await rowsNaming(tx, subject), before, 'an export changes nothing');
        const files = await tx.unsafe<{ family: string }[]>(procedureBlock('files'));
        assert.deepEqual(files.map(({ family }) => family).toSorted(), [
          'claims',
          'claims',
          'policies',
        ]);
      });
    });

    await t.test('keeps the content of a case that nobody approved for erasure', async () => {
      await undone(admin, async tx => {
        await erase(tx, '');
        assert.deepEqual(await search(tx), [
          'claim.companyName',
          'claim.description',
          'claim.title',
          'claim_case_fields.outside_handling_party',
          'claim_documents.name',
          'claim_messages.content',
          'claim_stage_history.note',
          'claim_threads.subject',
        ]);
      });
    });

    await t.test(
      'erases the person, records the act and leaves the neighbour unchanged',
      async () => {
        const before = await rowsNaming(admin, neighbour);
        await admin.begin(async tx => {
          await erase(tx, subject.case);
          assert.deepEqual(await search(tx), []);
        });
        assert.deepEqual(await rowsNaming(admin, neighbour), before);

        const left = await rowsNaming(admin, subject);
        assert.deepEqual(
          Object.keys(left),
          [
            'audit_log',
            'claim',
            'claim_case_fields',
            'claim_documents',
            'claim_messages',
            'claim_stage_history',
            'claim_threads',
            'document_access_log',
            'documents',
            'domain_event_keys',
            'lead_payment_attempts',
            'member_leads',
            'membership_periods',
            'service_requests',
            'subscriptions',
            'support_handoffs',
            'user',
            'crm_activities',
            'crm_leads',
          ].toSorted()
        );
        const [act] = await admin<{ metadata: unknown }[]>`select metadata from audit_log
        where entity_id = ${subject.user} and action = 'privacy.erasure_executed'`;
        assert.deepEqual(act?.metadata, {
          requestId: request.REQUEST_ID,
          cases: 1,
          method: 'written procedure',
        });
        await assert.rejects(
          admin.begin(tx => tx.unsafe(open())),
          /do not name one person/u
        );
      }
    );
  });
});
