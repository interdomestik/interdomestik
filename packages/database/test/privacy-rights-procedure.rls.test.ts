// Rehearses the written procedure (docs/runbooks/privacy-rights-requests.md) on a scratch database:
// the statements are read from the document, so the text a person follows is the text under test.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';

import { withDisposableClient } from '../src/disposable-client';
import { runSequentially } from './in-order';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import {
  erase,
  filesToDelete,
  forgottenColumns,
  open,
  ownRows,
  request,
  rowsNaming,
  run,
  search,
  sharedOnly,
  undone,
  untouched,
  type RequestValues,
} from './privacy-procedure.fixture';
import { register } from './privacy-register.fixture';
import {
  caseRows,
  insertRows,
  neighbour,
  passwordHash,
  procedureBlock,
  seedPrivacyRights,
  subject,
} from './privacy-rights.fixture';
import { proveTheLastCheck } from './privacy-rights-last-check.proofs';
import { provePersonalBoundaries } from './privacy-rights-shared.proofs';
import { deletionRequest, sharedPrefix } from './privacy-rights-shared.fixture';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const outcome = new Map<string, string>([
  ['delete', 'deleted'],
  ['anonymise', 'changed'],
  ['by trigger', 'changed'],
]);

/** The first is written by the erasure itself. Block 4 stops for every person of the second. */
const withoutRows = ['domain_event_keys', 'office_registrations'];
/** What the search shows after a complete erasure: the open points, and rows of the neighbour. */
const explained = [
  'audit_log.metadata',
  'audit_log.metadata.ipAddress',
  'audit_log.metadata.reason',
  'audit_log.metadata.userAgent',
  'claim_documents.file_path',
  'member_leads.email',
  'sponsor_roster_entries.email_normalized',
];

test('rehearsal of the privacy statements on synthetic persons: copy and erasure', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase('privacy_rights', async (admin, _, url) => {
    await migrateJournal(admin, migrations);
    await seedPrivacyRights(admin);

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

    await t.test('stops when the request does not name one member', async () => {
      const wrong: [RequestValues, RegExp][] = [
        [{ EMAIL: neighbour.email }, /do not name one person/u],
        [{ TENANT_ID: 'another-tenant' }, /do not name one person/u],
        [{ REQUEST_ID: '' }, /has no number/u],
        [
          { USER_ID: 'privacy-test-staff', EMAIL: 'privacy-test-staff@example.invalid' },
          /needs its own decision/u,
        ],
      ];
      await assert.rejects(
        admin.begin(tx => tx.unsafe(open().replace("('email=", "('mail="))),
        /does not have its five lines/u
      );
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
        [
          `update membership_periods set ends_before = current_date + 30
            where member_user_id = '${subject.user}'`,
          /a membership period still runs/u,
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

    await t.test('keeps the seeded secrets and others out of the copy', async () => {
      await undone(admin, async tx => {
        await tx.unsafe(open());
        const before = await rowsNaming(tx, subject);
        const parts = await tx.unsafe<{ part: string; records: unknown[] }[]>(
          procedureBlock('export')
        );
        const text = JSON.stringify(parts);
        assert.ok(parts.length > 25, `expected most parts to be filled, got ${parts.length}`);
        const { reason, ipAddress, userAgent } = deletionRequest(subject);
        for (const expected of [
          subject.name,
          subject.email,
          subject.phone,
          subject.case,
          reason,
          ipAddress,
          userAgent,
        ]) {
          assert.ok(text.includes(expected), `the export misses ${expected}`);
        }
        for (const secret of [passwordHash, '-qr', '-token', 'p256dh', '-tracking']) {
          assert.ok(!text.includes(secret), `the export holds ${secret}`);
        }
        for (const other of [
          neighbour.user,
          neighbour.name,
          neighbour.email,
          'privacy-test-staff',
          sharedPrefix,
        ]) {
          assert.ok(!text.includes(other), `the export holds ${other}`);
        }
        assert.deepEqual(await rowsNaming(tx, subject), before, 'an export changes nothing');
        const files = await tx.unsafe<{ family: string }[]>(procedureBlock('files'));
        // The statement orders the files by path, so the evidence bucket comes first.
        assert.deepEqual(
          files.map(({ family }) => family),
          ['claims', 'claims', 'claims', 'claims', 'policies']
        );
      });
    });

    await t.test('keeps the content of a case that nobody approved for erasure', async () => {
      await undone(admin, async tx => {
        await erase(tx, '');
        assert.deepEqual(
          (await search(tx)).filter(line => !explained.includes(line)),
          [
            'claim.companyName',
            'claim.description',
            'claim.title',
            'claim_case_fields.insurance_proof_reference',
            'claim_case_fields.outside_handling_party',
            'claim_documents.name',
            'claim_escalation_agreements.decision_reason',
            'claim_information_requests.explanation_for_member',
            'claim_information_requests.requested_information',
            'claim_messages.content',
            'claim_recovery_no_fee_evidence.reason',
            'claim_stage_history.note',
            'claim_threads.external_reference',
            'claim_threads.insurer_claim_no',
            'claim_threads.policy_no',
            'claim_threads.subject',
            'documents.description',
            'documents.file_name',
          ]
        );
      });
    });

    await t.test('lists no file of a case that is kept', async () => {
      const kept = { ...subject, case: 'privacy-test-case-kept' };
      await undone(admin, async tx => {
        await insertRows(tx, caseRows(kept));
        await erase(tx, subject.case);
        const files = await filesToDelete(tx);
        const paths = files.join(' ');
        assert.equal(files.length, 3);
        assert.ok(paths.includes(subject.case));
        assert.ok(!paths.includes(kept.case), 'a kept case would lose its file');
      });
    });

    await t.test('lets nobody add a case between the checks and the end', async () => {
      await undone(admin, async tx => {
        await tx.unsafe(open());
        await tx.unsafe(procedureBlock('stop'));
        await withDisposableClient(url.href, { applicationName: 'privacy_second' }, async other => {
          await assert.rejects(
            other.begin(async second => {
              await second`set local lock_timeout = '300ms'`;
              await insertRows(second, caseRows({ ...subject, case: 'late' }).slice(0, 1));
            }),
            { code: '55P03' }
          );
        });
      });
    });

    await provePersonalBoundaries(t, admin, url);
    await proveTheLastCheck(t, admin);

    await t.test('erases the seeded person and leaves the seeded neighbour', async () => {
      const others = untouched(await rowsNaming(admin, neighbour));
      const before = ownRows(await rowsNaming(admin, subject));
      const shared = sharedOnly(await rowsNaming(admin, subject));
      assert.deepEqual(Object.keys(shared), [
        'documents',
        'domain_events',
        'event_pii_keys',
        'event_pii_references',
        'lead_payment_attempts',
        'member_leads',
        'membership_family_members',
        'sponsor_roster_entries',
      ]);
      await admin.begin(async tx => {
        await erase(tx, subject.case);
        assert.deepEqual(await search(tx), explained);
        assert.equal((await filesToDelete(tx)).length, 3);
        await run(tx, 'last-check');
      });
      assert.deepEqual(untouched(await rowsNaming(admin, neighbour)), others);
      assert.deepEqual(sharedOnly(await rowsNaming(admin, subject)), shared);

      // What the database really changed, also by a trigger, against what the register says.
      const after = ownRows(await rowsNaming(admin, subject));
      assert.deepEqual(forgottenColumns(before, after), []);
      // The audit log is kept as the register says, also what the person's own request stored.
      assert.equal(register.audit_log.erasure, 'keep');
      assert.ok(register.audit_log.keptText.includes('metadata'));
      assert.equal(before.audit_log.length, 2);
      const log = new Map(after.audit_log.map(row => [row.id, row]));
      for (const row of before.audit_log) assert.deepEqual(log.get(row.id), row);
      const result = (name: string) => {
        if (!Object.hasOwn(after, name)) return 'deleted';
        return isDeepStrictEqual(after[name], before[name]) ? 'unchanged' : 'changed';
      };
      for (const name of Object.keys(before)) {
        if (name === 'audit_log') continue;
        assert.equal(result(name), outcome.get(register[name].erasure) ?? 'unchanged', name);
      }
      const added = Object.keys(after).filter(name => !Object.hasOwn(before, name));
      assert.deepEqual(added, ['domain_event_keys']);
      const untried = Object.entries(register)
        .filter(([name, { erasure }]) => outcome.has(erasure) && !Object.hasOwn(before, name))
        .map(([name]) => name);
      assert.deepEqual(new Set(untried), new Set(withoutRows));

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
    });
  });
});
