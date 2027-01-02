import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg/scratch-database';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import {
  decide,
  seedAddressMapping,
  withDecisionLocks,
  withDecisionOperator,
} from './__tests__/decision-operators.fixture';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a approval refuses missing evidence, then atomically links exact decision/B1/row versions',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({
          ok: true,
          status: 'verified',
        });
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        await seedAddressMapping(f);
        await f.db`update b2a.address_mappings set withdrawn=true where import_row_id=${f.row}`;
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toEqual({
          ok: false,
          code: 'invalid',
        });
        await f.db`update b2a.address_mappings set withdrawn=false where import_row_id=${f.row}`;
        const approved = await withDecisionLocks(f, o, tx => decide(f, o, tx));
        expect(approved).toMatchObject({ ok: true, status: 'approved' });
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toEqual(approved);
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx, true, 'another'))).toEqual({
          ok: false,
          code: 'terminal',
        });
        const [link] =
          await f.db`select l.decision,l.decided_by=r.actor_user_id as actor_equal,l.decided_at=r.occurred_at as time_equal,l.digest=r.digest as digest_equal,
      (select count(*)::int from b2a.row_versions) as rows,
      (select member_user_id from public.membership_import_rows where id=${f.row}) as imported_member
      from public.membership_import_lists l
      join public.membership_prior_paid_list_revisions r on r.list_id=l.id where l.id=${f.list}`;
        expect(link).toEqual({
          decision: 'approved',
          actor_equal: true,
          time_equal: true,
          digest_equal: true,
          rows: 1,
          imported_member: expect.any(String),
        });
        const sold = await f.runtime.begin(async tx => {
          await tx`select set_config('app.current_tenant_id', ${f.tenant}, true),
            set_config('app.current_access_tenant_id', ${f.tenant}, true)`;
          return tx`select s.id from public.membership_sales s
            left join public.member_leads l on (l.tenant_id,l.id)=(s.tenant_id,s.lead_id)
            where s.tenant_id=${f.tenant} and
              ${link.imported_member} in (s.member_user_id, l.converted_user_id)`;
        });
        expect(sold).toHaveLength(0);
      })
    );
  },
  30000
);
it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a rejection is terminal without approval or admitted rows',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx, false))).toMatchObject({
          ok: true,
          status: 'rejected',
        });
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toEqual({
          ok: false,
          code: 'terminal',
        });
        expect(
          await f.db`select revision from public.membership_prior_paid_list_revisions`
        ).toHaveLength(0);
        expect(await f.db`select row_revision from b2a.row_versions`).toHaveLength(0);
        expect(await f.db`select reason_code from b2a.audit where command='reject'`).toEqual([
          { reason_code: 'source_rejected' },
        ]);
      })
    );
  },
  30000
);
