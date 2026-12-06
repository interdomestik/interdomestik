import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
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
      (select count(*)::int from b2a.row_versions) as rows from public.membership_import_lists l
      join public.membership_prior_paid_list_revisions r on r.list_id=l.id where l.id=${f.list}`;
        expect(link).toEqual({
          decision: 'approved',
          actor_equal: true,
          time_equal: true,
          digest_equal: true,
          rows: 1,
        });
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
