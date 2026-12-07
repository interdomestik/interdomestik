import { expect, it } from 'vitest';

import { scratchServerMissing } from '../../../database/test/pg16/scratch-database';
import { subjectColumns } from './__tests__/command-schema.test-support';
import {
  verify,
  usePriorPaidCommandTemplate,
  withCommandFixture,
  withCommandLocks,
} from './__tests__/commands.fixture';
import type { CommandFixture, Tx } from './__tests__/commands.fixture';
import { installFinanceWithdrawal } from './__tests__/finance-withdrawal.test-support';

usePriorPaidCommandTemplate();

type WithdrawalState =
  'pending' | 'rejected' | 'approved-no-row' | 'active' | 'row-revoked' | 'root-revoked';
const states: WithdrawalState[] = [
  'pending',
  'rejected',
  'approved-no-row',
  'active',
  'row-revoked',
  'root-revoked',
];

async function prepareState(f: CommandFixture, state: WithdrawalState) {
  if (state === 'pending') return;
  const decision = state === 'rejected' ? 'rejected' : 'approved';
  await f.db`update public.membership_import_lists set decision=${decision}, decided_by=${f.actor},
    decided_at=clock_timestamp(),decided_digest=digest where id=${f.list}`;
  if (state === 'rejected') return;
  await f.db`insert into public.membership_prior_paid_list_revisions
    (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
    select tenant_id,legal_entity_id,id,origin,digest,1,'approved',${f.actor},clock_timestamp()
    from public.membership_import_lists where id=${f.list}`;
  if (state === 'approved-no-row') return;
  await f.db.unsafe(`insert into b2a.row_versions
    (${subjectColumns},list_digest,finance_verification_id,finance_revision,list_revision,row_revision,occurred_at)
    select ${subjectColumns},list_digest,finance_verification_id,1,1,1,clock_timestamp()
    from b2a.finance_versions where revision=1`);
  if (state === 'row-revoked') {
    await f.db.unsafe(`insert into b2a.row_versions
      (${subjectColumns},list_digest,finance_verification_id,finance_revision,list_revision,row_revision,predecessor,occurred_at,reason)
      select ${subjectColumns},list_digest,finance_verification_id,1,1,2,1,clock_timestamp(),'member_binding_invalid'
      from b2a.finance_versions where revision=1`);
  }
  if (state === 'root-revoked') {
    await f.db`insert into public.membership_prior_paid_list_revisions
      (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,predecessor_revision,actor_user_id,occurred_at,reason_code)
      select tenant_id,legal_entity_id,id,origin,digest,2,'revoked',1,${f.actor},clock_timestamp(),'approval_withdrawn'
      from public.membership_import_lists where id=${f.list}`;
  }
}

async function withdraw(
  f: CommandFixture,
  tx: Tx,
  version: string,
  key = 'withdraw-one',
  digest?: string
) {
  const [computed] = await tx`select encode(sha256(convert_to(
    jsonb_build_array(${f.actor}::text,${f.tenant}::text,${f.row}::text,${version}::text)::text,'UTF8')),'hex') as digest`;
  const [reply] = await tx`select b2a.withdraw_finance(${f.actor},${f.tenant},${f.token},
    ${f.row},${version},${key},${digest ?? computed.digest}) as result`;
  return reply.result as {
    ok: boolean;
    status?: string;
    code?: string;
    commandId?: string;
    versionId?: string;
  };
}

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1').for(states)(
  'B2a Finance withdrawal is terminal and atomic for %s',
  { timeout: 30000 },
  async (state, context) => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      await installFinanceWithdrawal(f.db, f.owner);
      await f.db`grant execute on function b2a.withdraw_finance(text,text,text,text,text,text,text) to ${f.db(f.operator)}`;
      const verified = await withCommandLocks(f, tx => verify(f, tx));
      expect(verified).toMatchObject({ ok: true, status: 'verified' });
      const version = verified.versionId!;
      const [originalVerifier] =
        await f.db`select verifier_id,designation_id from b2a.finance_versions
        where finance_verification_id=${version} and revision=1`;
      await prepareState(f, state);
      const beforeRows =
        await f.db`select row_revision,reason from b2a.row_versions order by row_revision`;
      const outcome = await withCommandLocks(f, tx => withdraw(f, tx, version));
      expect(outcome).toMatchObject({ ok: true, status: 'revoked', versionId: version });
      expect(Object.keys(outcome).sort()).toEqual(['commandId', 'ok', 'status', 'versionId']);
      expect(await withCommandLocks(f, tx => withdraw(f, tx, version))).toEqual(outcome);
      expect(await withCommandLocks(f, tx => withdraw(f, tx, version, 'another-key'))).toEqual({
        ok: false,
        code: 'conflict',
      });
      expect(
        await withCommandLocks(f, tx => withdraw(f, tx, version, 'withdraw-one', 'd'.repeat(64)))
      ).toEqual({ ok: false, code: 'invalid' });
      expect(
        await f.db`select revision,predecessor,reason from b2a.finance_versions order by revision`
      ).toEqual([
        { revision: 1, predecessor: null, reason: null },
        { revision: 2, predecessor: 1, reason: 'proof_withdrawn' },
      ]);
      const [withdrawalActor] =
        await f.db`select verifier_id,designation_id,revoker_id,revoker_designation_id
        from b2a.finance_versions where finance_verification_id=${version} and revision=2`;
      expect(withdrawalActor).toEqual({
        ...originalVerifier,
        revoker_id: f.actor,
        revoker_designation_id: f.designation,
      });
      const rows =
        await f.db`select row_revision,reason from b2a.row_versions order by row_revision`;
      if (state === 'active' || state === 'root-revoked') {
        expect(rows).toEqual([...beforeRows, { row_revision: 2, reason: 'proof_withdrawn' }]);
      } else expect(rows).toEqual(beforeRows);
      const [receipts] =
        await f.db`select count(*)::int as count from b2a.receipts where command='withdraw_finance'`;
      const [audit] =
        await f.db`select count(*)::int as count from b2a.audit where command='withdraw_finance'`;
      expect(receipts.count).toBe(1);
      expect(audit.count).toBe(1);
    });
  }
);

it.runIf(process.env.BILLING_RLS_INTEGRATION === '1')(
  'B2a withdrawal rechecks authority and rolls back every failed append',
  async context => {
    const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
    if (missing) return context.skip(missing);
    await withCommandFixture(async f => {
      await installFinanceWithdrawal(f.db, f.owner);
      await f.db`grant execute on function b2a.withdraw_finance(text,text,text,text,text,text,text) to ${f.db(f.operator)}`;
      const verified = await withCommandLocks(f, tx => verify(f, tx));
      const version = verified.versionId!;
      for (const [actor, tenant, token] of [
        [null, f.tenant, f.token],
        [f.actor, null, f.token],
        [f.actor, f.tenant, null],
        ['', f.tenant, f.token],
        [f.actor, '', f.token],
        [f.actor, f.tenant, ''],
        ['foreign-actor', f.tenant, f.token],
        [f.actor, 'foreign-tenant', f.token],
        [f.actor, f.tenant, 'foreign-token'],
      ]) {
        const result = await withCommandLocks(f, async tx => {
          const [reply] = await tx`select b2a.withdraw_finance(${actor},${tenant},${token},
            ${f.row},${version},'denied',${'a'.repeat(64)}) as result`;
          return reply.result;
        });
        expect(result).toEqual({ ok: false, code: 'forbidden' });
      }
      const [noLock] =
        await f.finance`select b2a.withdraw_finance(${f.actor},${f.tenant},${f.token},
        ${f.row},${version},'no-lock',${'a'.repeat(64)}) as result`;
      expect(noLock.result).toEqual({ ok: false, code: 'forbidden' });
      await f.db`update b2a.finance_designations set revoked=true where id=${f.designation}`;
      expect(await withCommandLocks(f, tx => withdraw(f, tx, version))).toEqual({
        ok: false,
        code: 'forbidden',
      });
      await f.db`update b2a.finance_designations set revoked=false where id=${f.designation}`;
      expect(await withCommandLocks(f, tx => withdraw(f, tx, 'different-proof'))).toEqual({
        ok: false,
        code: 'proof_mismatch',
      });

      await f.db
        .unsafe(`create function b2a.reject_withdrawal_audit() returns trigger language plpgsql
        set search_path=pg_catalog as $$begin
          if new.command='withdraw_finance' then raise exception 'synthetic withdrawal audit failure'; end if;
          return new;
        end$$;
        create trigger fail_withdrawal_audit before insert on b2a.audit
          for each row execute function b2a.reject_withdrawal_audit()`);
      expect(await withCommandLocks(f, tx => withdraw(f, tx, version))).toEqual({
        ok: false,
        code: 'invalid',
      });
      expect(await f.db`select revision from b2a.finance_versions`).toEqual([{ revision: 1 }]);
      expect(await f.db`select command from b2a.receipts where command='withdraw_finance'`).toEqual(
        []
      );
      expect(await f.db`select command from b2a.audit where command='withdraw_finance'`).toEqual(
        []
      );
      await f.db`drop trigger fail_withdrawal_audit on b2a.audit`;
      const outcomes = await Promise.all([
        withCommandLocks(f, tx => withdraw(f, tx, version)),
        withCommandLocks(f, tx => withdraw(f, tx, version)),
      ]);
      expect(outcomes[0]).toMatchObject({ ok: true, status: 'revoked' });
      expect(outcomes[1]).toEqual(outcomes[0]);
      expect(await f.db`select revision from b2a.finance_versions order by revision`).toEqual([
        { revision: 1 },
        { revision: 2 },
      ]);
    });
  },
  30000
);
