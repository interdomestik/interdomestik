import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { withSourceRecorder, recordSource } from './__tests__/source-recorder.test-support';
import { insert } from '../../../database/test/sponsor-seed.test-support';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import { submit, withSubmissionFixture, withSubmissionLocks } from './__tests__/submission.fixture';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a company approval binds each Finance proof and authoritative agreement year, atomically for the receipt',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withSubmissionFixture(
        f,
        async (receipt, o) => {
          await f.db`update b2a.preview_rows set evidence_class='receipt' where import_row_id=${receipt.rows[1]}`;
          expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toMatchObject(
            { ok: true }
          );
          const lists =
            await f.db`select * from public.membership_import_lists where upload_key=${receipt.upload} order by upload_position`;
          const [recorder] =
            await f.db`select recorder_id from b2a.sources where handle=${f.handle}`;
          const designation = randomUUID(),
            assignment = randomUUID();
          await f.db`insert into b2a.finance_designations values(${designation},${f.actor},${f.tenant},${lists[0].legal_entity_id},
      'company_year',${lists[0].contract_year_id},${recorder.recorder_id},now()-interval '1 day',now()+interval '1 day',false)`;
          await insert(f.db, 'membership_import_assignments', {
            id: assignment,
            tenant_id: f.tenant,
            legal_entity_id: lists[0].legal_entity_id,
            staff_user_id: o.actor,
            capacity: 'decision',
            sponsor_id: lists[0].sponsor_id,
            approved_by: recorder.recorder_id,
            evidence_ref: 'delegation:' + randomUUID(),
            valid_from: '2020-01-01T00:00:00Z',
            valid_until: '2099-01-01T00:00:00Z',
          });
          for (let index = 0; index < lists.length; index += 1) {
            const handle = randomUUID();
            await withSourceRecorder(
              f.db,
              f.tenant,
              lists[index].legal_entity_id,
              { kind: 'company_year', id: lists[index].contract_year_id },
              recorder.recorder_id,
              async sourceRecorder => {
                const recorded = await recordSource(
                  sourceRecorder,
                  receipt.rows[index],
                  handle,
                  'company-invoice-v' + index
                );
                expect(recorded).toMatchObject({ ok: true, status: 'recorded' });
              }
            );
            const rowContext = {
              ...f,
              list: receipt.lists[index],
              row: receipt.rows[index],
              handle,
              designation,
            };
            expect(
              await withCommandLocks(rowContext, tx => verify(rowContext, tx, 'verify-' + index))
            ).toMatchObject({ ok: true, status: 'verified' });
            await f.db`insert into b2a.agreements values(${lists[index].id},${f.tenant},${lists[index].legal_entity_id},${lists[index].digest},
        ${lists[index].sponsor_id},${lists[index].term_id},${lists[index].contract_year_id},${'agreement-v' + index},1,${'b'.repeat(64)},
        true,true,false,'2040-01-01','2041-01-01',${recorder.recorder_id},${'agreement-decision-' + index},now())`;
          }
          async function approve() {
            return withSubmissionLocks(
              { ...f, finance: o.client },
              {
                ...receipt,
                client: o.client,
                actor: o.actor,
                token: o.token,
                authority: o.authority,
                assignments: [assignment],
              },
              async tx => {
                const [{ digest }] =
                  await tx`select encode(sha256(convert_to(jsonb_build_array(${o.actor}::text,${f.tenant}::text,${receipt.lists[0]}::text,true)::text,'UTF8')),'hex') as digest`;
                const [{ result }] =
                  await tx`select b2a.approve_list(${o.actor},${f.tenant},${o.token},${receipt.lists[0]},'company-approval',${digest}) as result`;
                return result;
              }
            );
          }
          for (const patch of [
            { signed: false },
            { approved: false },
            { withdrawn: true },
            { revision: 0 },
            { contract_year_id: 'another-year' },
            { tenant_id: 'foreign' },
            { legal_entity_id: 'foreign' },
            { sponsor_id: 'another-sponsor' },
            { term_id: 'another-term' },
            { starts_on: '2041-01-01' },
            { ends_before: '2040-12-31' },
            { version_id: '' },
            { digest: '' },
          ]) {
            const [original] =
              await f.db`select * from b2a.agreements where list_id=${receipt.lists[1]}`;
            await f.db`update b2a.agreements set ${f.db(patch)} where list_id=${receipt.lists[1]}`;
            expect(await approve()).toEqual({ ok: false, code: 'invalid' });
            expect(
              await f.db`select count(*)::int n from public.membership_prior_paid_list_revisions where list_id=any(${f.db.array(receipt.lists)}::text[])`
            ).toEqual([{ n: 0 }]);
            await f.db`update b2a.agreements set ${f.db(original)} where list_id=${receipt.lists[1]}`;
          }
          // NULL commercial revision on both real lists still requires the separate exact agreement.
          expect(lists.map(list => list.commercial_revision)).toEqual([null, null]);
          expect(await approve()).toMatchObject({ ok: true, status: 'approved' });
          const versions =
            await f.db`select agreement_version_id,evidence_class from b2a.row_versions order by agreement_version_id`;
          expect(versions).toEqual([
            { agreement_version_id: 'agreement-v0', evidence_class: 'invoice' },
            { agreement_version_id: 'agreement-v1', evidence_class: 'receipt' },
          ]);
        },
        true
      )
    );
  },
  30000
);
