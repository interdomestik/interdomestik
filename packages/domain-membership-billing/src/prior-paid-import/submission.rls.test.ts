import { expect, it } from 'vitest';
import {
  B2A_LONG_CASE_TIMEOUT_MS,
  usePriorPaidCommandTemplate,
  withCommandFixture,
} from './__tests__/commands.fixture';
import { submit, withSubmissionFixture, withSubmissionLocks } from './__tests__/submission.fixture';

usePriorPaidCommandTemplate();

const test = it.runIf(process.env.BILLING_RLS_INTEGRATION === '1');

test.each([false, true])(
  'B2a submits the complete ordered receipt and company seats=%s',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async company => {
    await withCommandFixture(async f =>
      withSubmissionFixture(
        f,
        async receipt => {
          const result = await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx));
          expect(result).toMatchObject({ ok: true, status: 'pending' });
          expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual(
            result
          );
          expect(
            await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx, 'another'))
          ).toEqual({ ok: false, code: 'terminal' });
          expect(
            await f.db`select count(*)::int n from b2a.admitted_address_versions where list_id=any(${f.db.array(receipt.lists)}::text[]) and version='confirmed-address-v1' and approved_source_version='approved-source-v1'`
          ).toEqual([{ n: 2 }]);
          const lists =
            await f.db`select id,decision,submitted_by,upload_position from public.membership_import_lists where upload_key=${receipt.upload} order by upload_position`;
          expect(lists.map(r => r.id)).toEqual(receipt.lists);
          expect(lists.every(r => r.decision === null && r.submitted_by === receipt.actor)).toBe(
            true
          );
          expect(
            await f.db`select count(*)::int n from public.membership_import_rows where list_id=any(${f.db.array(receipt.lists)}::text[])`
          ).toEqual([{ n: 2 }]);
          expect(
            await f.db`select count(*)::int n from public.sponsor_contract_year_seats where import_row_id=any(${f.db.array(receipt.rows)}::text[])`
          ).toEqual([{ n: company ? 2 : 0 }]);
          expect(
            await f.db`select count(*)::int n from public.membership_prior_paid_list_revisions where list_id=any(${f.db.array(receipt.lists)}::text[])`
          ).toEqual([{ n: 0 }]);
          expect(await f.db`select count(*)::int n from b2a.audit where command='submit'`).toEqual([
            { n: 1 },
          ]);
        },
        company
      )
    );
  }
);

test(
  'B2a submission rereads trusted scope, address and finite date before writing',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withSubmissionFixture(f, async receipt => {
        for (const field of ['actor', 'tenant', 'token'] as const) {
          expect(
            await withSubmissionLocks(f, receipt, tx =>
              submit(f, receipt, tx, 'deny', { [field]: null })
            )
          ).toEqual({ ok: false, code: 'forbidden' });
          expect(
            await withSubmissionLocks(f, receipt, tx =>
              submit(f, receipt, tx, 'deny', { [field]: 'invented' })
            )
          ).toEqual({ ok: false, code: 'forbidden' });
        }
        expect(
          await withSubmissionLocks(f, receipt, tx =>
            submit(f, receipt, tx, 'deny', { handle: 'unknown' })
          )
        ).toEqual({ ok: false, code: 'proof_unavailable' });
        await f.db`update b2a.address_mappings set withdrawn=true where import_row_id=${receipt.rows[1]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'proof_unavailable',
        });
        await f.db`update b2a.address_mappings set withdrawn=false where import_row_id=${receipt.rows[1]}`;
        await f.db`update b2a.preview_rows set paid_through='2000-01-01' where import_row_id=${receipt.rows[1]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'proof_unavailable',
        });
        await f.db`update b2a.preview_rows set paid_through='2040-12-31' where import_row_id=${receipt.rows[1]}`;
        await f.db`update public.membership_import_assignments set revoked_at=now(),revoked_by=approved_by where id=${receipt.assignments[1]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'forbidden',
        });
        expect(
          await f.db`select count(*)::int n from public.membership_import_lists where upload_key=${receipt.upload}`
        ).toEqual([{ n: 0 }]);
        expect(await f.db`select count(*)::int n from b2a.receipts where command='submit'`).toEqual(
          [{ n: 0 }]
        );
      })
    );
  }
);

test.each([false, true])(
  'B2a real deferred completeness failure rolls back receipt, row and audit, seats=%s',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async company => {
    await withCommandFixture(async f =>
      withSubmissionFixture(
        f,
        async receipt => {
          if (company)
            await f.db`update b2a.preview_rows set seat_id=null where import_row_id=${receipt.rows[1]}`;
          else
            await f.db`update b2a.preview_lists set row_count=2 where list_id=${receipt.lists[1]}`;
          expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
            ok: false,
            code: 'invalid',
          });
          expect(
            await f.db`select sqlstate,constraint_name from b2a.failure_census where command='submit'`
          ).toEqual([
            {
              sqlstate: '23514',
              constraint_name: company
                ? 'membership_import_lists_seated'
                : 'membership_import_lists_complete',
            },
          ]);
          expect(
            await f.db`select count(*)::int n from public.membership_import_lists where upload_key=${receipt.upload}`
          ).toEqual([{ n: 0 }]);
          expect(
            await f.db`select count(*)::int n from public.membership_import_rows where list_id=any(${f.db.array(receipt.lists)}::text[])`
          ).toEqual([{ n: 0 }]);
          expect(
            await f.db`select count(*)::int n from b2a.receipts where command='submit'`
          ).toEqual([{ n: 0 }]);
          expect(await f.db`select count(*)::int n from b2a.audit where command='submit'`).toEqual([
            { n: 0 },
          ]);
        },
        company
      )
    );
  }
);

test(
  'B2a submission rejects receipt cardinality and bound position mismatches',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withSubmissionFixture(f, async receipt => {
        await f.db`update b2a.preview_receipts set list_count=3 where handle=${receipt.handle}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        await f.db`update b2a.preview_receipts set list_count=2 where handle=${receipt.handle}`;
        await f.db`update b2a.preview_lists set position=3 where list_id=${receipt.lists[1]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        expect(
          await f.db`select count(*)::int n from public.membership_import_lists where upload_key=${receipt.upload}`
        ).toEqual([{ n: 0 }]);
      })
    );
  }
);

test(
  'B2a submission enforces the 500-row cap and keeps upstream catalogs private',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withSubmissionFixture(f, async receipt => {
        await expect(receipt.client`select * from b2a.preview_receipts`).rejects.toMatchObject({
          code: '42501',
        });
        await expect(
          receipt.client`update b2a.preview_receipts set clean=true`
        ).rejects.toMatchObject({
          code: '42501',
        });
        await f.db`insert into b2a.preview_rows
        select handle,gen_random_uuid()::text,list_id,n,member_user_id,member_verified_at,
          evidence_class,evidence_ref,paid_through,null,null,null
        from b2a.preview_rows cross join generate_series(2,500) n where import_row_id=${receipt.rows[0]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        expect(
          await f.db`select count(*)::int n from public.membership_import_lists where upload_key=${receipt.upload}`
        ).toEqual([{ n: 0 }]);
        expect(await f.db`select count(*)::int n from b2a.receipts where command='submit'`).toEqual(
          [{ n: 0 }]
        );
      })
    );
  }
);

test(
  'B2a receipt row pair and import-only function grants refuse alternate evidence paths',
  { timeout: B2A_LONG_CASE_TIMEOUT_MS },
  async () => {
    await withCommandFixture(async f =>
      withSubmissionFixture(f, async receipt => {
        await expect(
          receipt.client`select b2a.verify_finance(null,null,null,null,null,null,null)`
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          f.finance`select b2a.submit_list(null,null,null,null,null,null)`
        ).rejects.toMatchObject({ code: '42501' });
        await expect(
          receipt.client`update public.membership_import_lists set decision='approved'`
        ).rejects.toMatchObject({ code: '42501' });
        const other = 'other-receipt';
        await f.db`insert into b2a.preview_receipts select ${other},tenant_id,upload_key,fingerprint,list_count,parser_version,
      canonicalization_version,recorder_id,approved_source_version,clean,withdrawn from b2a.preview_receipts where handle=${receipt.handle}`;
        await expect(
          f.db`update b2a.preview_rows set handle=${other} where import_row_id=${receipt.rows[0]}`
        ).rejects.toMatchObject({ code: '23503', constraint_name: 'b2a_preview_row_list_fk' });
        await f.db`alter table b2a.preview_rows drop constraint b2a_preview_row_list_fk`;
        await f.db`update b2a.preview_rows set handle=${other} where import_row_id=${receipt.rows[0]}`;
        expect(await withSubmissionLocks(f, receipt, tx => submit(f, receipt, tx))).toEqual({
          ok: false,
          code: 'proof_unavailable',
        });
        expect(
          await f.db`select count(*)::int n from public.membership_import_lists where upload_key=${receipt.upload}`
        ).toEqual([{ n: 0 }]);
        expect(await f.db`select count(*)::int n from b2a.admitted_address_versions`).toEqual([
          { n: 0 },
        ]);
      })
    );
  }
);
