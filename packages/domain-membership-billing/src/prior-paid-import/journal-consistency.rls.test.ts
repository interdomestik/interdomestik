import { expect, it } from 'vitest';
import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { subjectColumns } from './__tests__/command-schema.test-support';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import { seedAddressMapping, withDecisionOperator } from './__tests__/decision-operators.fixture';

usePriorPaidCommandTemplate();

it
  .runIf(process.env.BILLING_RLS_INTEGRATION === '1')
  .for(['decision-only', 'journal-only', 'wrong-actor', 'wrong-time', 'wrong-digest'])(
  'B2a real deferred consistency rejects %s without committing either approval half',
  { timeout: 30000 },
  async (mode, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({ ok: true });
        await seedAddressMapping(f);
        await expect(
          f.db.begin(async tx => {
            const [{ at }] = await tx`select clock_timestamp() as at`;
            if (mode !== 'journal-only')
              await tx`update public.membership_import_lists set decision='approved',decided_by=${o.actor},decided_at=${at},decided_digest=digest where id=${f.list}`;
            if (mode !== 'decision-only')
              await tx`insert into public.membership_prior_paid_list_revisions
        (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
        select tenant_id,legal_entity_id,id,origin,case when ${mode === 'wrong-digest'} then ${'d'.repeat(64)} else digest end,1,'approved',${mode === 'wrong-actor' ? f.actor : o.actor},${at}::timestamptz+${mode === 'wrong-time' ? '1 second' : '0 second'}::interval
        from public.membership_import_lists where id=${f.list}`;
            if (mode === 'wrong-actor' || mode === 'wrong-time')
              await tx.unsafe(`insert into b2a.row_versions
        (${subjectColumns},list_digest,finance_verification_id,finance_revision,list_revision,row_revision,occurred_at)
        select ${subjectColumns},list_digest,finance_verification_id,1,1,1,clock_timestamp() from b2a.finance_versions where revision=1`);
          })
        ).rejects.toMatchObject({
          code: mode === 'wrong-digest' ? '23503' : '23514',
          constraint_name:
            mode === 'wrong-digest'
              ? 'membership_prior_paid_list_revision_list_fk'
              : 'b2a_decision_linkage',
        });
        expect(
          await f.db`select revision from public.membership_prior_paid_list_revisions`
        ).toHaveLength(0);
        expect(await f.db`select row_revision from b2a.row_versions`).toHaveLength(0);
        const [source] =
          await f.db`select decision from public.membership_import_lists where id=${f.list}`;
        expect(source.decision).toBeNull();
      })
    );
  }
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1').for(['null-predecessor', 'decreasing-time'])(
  'B2a Finance journal refuses %s before terminal publication',
  { timeout: 30000 },
  async (mode, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({ ok: true });
      await expect(
        f.db
          .unsafe(`insert into b2a.finance_versions (${subjectColumns},list_digest,finance_verification_id,revision,predecessor,
      object_version,content_digest,source_handle,recorder_id,recorder_authority,verifier_id,designation_id,designation_revision,source_recorded_at,
      occurred_at,revoker_id,revoker_designation_id,revoker_designation_revision,reason)
      select ${subjectColumns},list_digest,finance_verification_id,2,${mode === 'null-predecessor' ? 'null' : '1'},
      object_version,content_digest,source_handle,recorder_id,recorder_authority,verifier_id,designation_id,designation_revision,source_recorded_at,
      occurred_at${mode === 'decreasing-time' ? "-interval '1 second'" : ''},verifier_id,designation_id,designation_revision,'proof_withdrawn'
      from b2a.finance_versions where revision=1`)
      ).rejects.toMatchObject({ code: '23514' });
      expect(await f.db`select revision from b2a.finance_versions order by revision`).toEqual([
        { revision: 1 },
      ]);
    });
  }
);
