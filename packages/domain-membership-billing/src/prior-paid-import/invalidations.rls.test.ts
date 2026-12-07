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
import { installInvalidationCommands } from './__tests__/invalidation-commands.test-support';

usePriorPaidCommandTemplate();

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1').for([false, true])(
  'B2a terminal invalidation row=%s preserves immutable approval and retry outcome',
  { timeout: 30000 },
  async (isRow, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f =>
      withDecisionOperator(f, async o => {
        await installInvalidationCommands(f.db, f.owner);
        await f.db`grant execute on function b2a.revoke_list(text,text,text,text,text,text,text),b2a.invalidate_row(text,text,text,text,text,text,text,text) to ${f.db(o.login)}`;
        expect(await withCommandLocks(f, tx => verify(f, tx))).toMatchObject({ ok: true });
        await seedAddressMapping(f);
        expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toMatchObject({ ok: true });
        const target = isRow ? f.row : f.list;
        const reason = isRow ? 'member_binding_invalid' : 'approval_withdrawn';
        const fact = isRow ? 'verified-binding-fault' : null;
        if (isRow)
          await f.db`insert into b2a.binding_faults select 'verified-binding-fault',tenant_id,legal_entity_id,list_id,import_row_id,member_user_id,finance_verification_id,1,
        'member_binding_invalid',${o.actor},now(),false from b2a.row_versions where row_revision=1`;

        async function invalidate(key = 'invalidate') {
          return withDecisionLocks(f, o, async tx => {
            const [{ digest }] =
              await tx`select encode(sha256(convert_to(jsonb_build_array(${o.actor}::text,${f.tenant}::text,${target}::text,${isRow}::boolean,${reason}::text,${fact}::text)::text,'UTF8')),'hex') as digest`;
            const [{ result }] = isRow
              ? await tx`select b2a.invalidate_row(${o.actor},${f.tenant},${o.token},${target},${reason},${fact},${key},${digest}) as result`
              : await tx`select b2a.revoke_list(${o.actor},${f.tenant},${o.token},${target},${reason},${key},${digest}) as result`;
            return result;
          });
        }
        if (isRow) {
          expect(await invalidate()).toEqual({ ok: false, code: 'proof_unavailable' });
          await f.db`update b2a.address_mappings set withdrawn=true where import_row_id=${f.row}`;
        }
        const outcome = await invalidate();
        expect(outcome).toMatchObject({ ok: true, status: 'revoked' });
        expect(await invalidate()).toEqual(outcome);
        expect(await invalidate('another-key')).toEqual({ ok: false, code: 'conflict' });
        const [source] =
          await f.db`select decision from public.membership_import_lists where id=${f.list}`;
        expect(source.decision).toBe('approved');
        expect(
          await f.db`select row_revision from b2a.row_versions order by row_revision`
        ).toHaveLength(isRow ? 2 : 1);
        expect(
          await f.db`select revision from public.membership_prior_paid_list_revisions order by revision`
        ).toHaveLength(isRow ? 1 : 2);
        if (!isRow)
          expect(await withDecisionLocks(f, o, tx => decide(f, o, tx))).toMatchObject({
            ok: true,
            status: 'revoked',
          });
      })
    );
  }
);
