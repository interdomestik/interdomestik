import assert from 'node:assert/strict';
import type postgres from 'postgres';

import { quoteIdentifier } from '../../../../database/test/rls-test-connection';
import { subjectColumns } from './command-schema.test-support';

assert.ok(process.env.VITEST, 'B2a withdrawal SQL requires the test runner');

export async function installFinanceWithdrawal(client: postgres.Sql, owner: string) {
  return client.begin(async db => {
    const originalSubject = subjectColumns
      .split(',')
      .map(name => 'v.' + name.trim())
      .join(',');
    await db.unsafe(`
    create function b2a.withdraw_finance(p_actor text,p_tenant text,p_token text,p_row text,
      p_version text,p_key text,p_digest text)
    returns jsonb language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare p b2a.principals; v b2a.finance_versions; s b2a.sources;
      d b2a.finance_designations; old b2a.receipts;
      command_id text; result jsonb; expected_digest text; event_time timestamptz;
    begin
      if current_setting('transaction_isolation') <> 'read committed' then
        return '{"ok":false,"code":"isolation_required"}'; end if;
      select * into p from b2a.principals where login=session_user and login_oid=(select usesysid from pg_stat_activity where pid=pg_backend_pid()) and exists(select from pg_roles where oid=login_oid and rolname=session_user);
      if p.actor_id is null or p_actor is null or p_tenant is null or p_token is null
        or p_actor='' or p_tenant='' or p_token=''
        or p.actor_id is distinct from p_actor or p.tenant_id is distinct from p_tenant
        or p.session_token is distinct from p_token or p.expires_at<=clock_timestamp()
        or p.role_name<>'staff' or not exists (select from public."user" u
          where u.id=p.actor_id and u.tenant_id=p.tenant_id and u.role=p.role_name) then
        return '{"ok":false,"code":"forbidden"}'; end if;
      select * into v from b2a.finance_versions where tenant_id=p.tenant_id
        and import_row_id=p_row and finance_verification_id=p_version and revision=1;
      if v.finance_verification_id is null then return '{"ok":false,"code":"proof_mismatch"}'; end if;
      select * into s from b2a.sources where handle=v.source_handle;
      if s.handle is null then return '{"ok":false,"code":"proof_mismatch"}'; end if;
      select * into d from b2a.finance_designations where actor_id=p.actor_id and tenant_id=p.tenant_id
        and legal_entity_id=v.legal_entity_id and target_kind=s.target_kind and target_id=s.target_id
        and valid_from<=clock_timestamp() and valid_until>clock_timestamp() and not revoked;
      if d.id is null or not b2a.has_lock('authority:'||d.id,'ShareLock')
        or not b2a.has_lock(b2a.root_key(v.tenant_id,v.list_id),'ExclusiveLock') then
        return '{"ok":false,"code":"forbidden"}'; end if;
      if not exists (select from public.membership_import_lists l where
        l.tenant_id=v.tenant_id and l.legal_entity_id=v.legal_entity_id and l.id=v.list_id
        and l.origin=v.origin and l.digest=v.list_digest
        and ((l.origin='prior_paid_individual' and s.target_kind='individual_source' and s.target_id=l.source_key)
          or (l.origin='prior_paid_company' and s.target_kind='company_year' and s.target_id=l.contract_year_id))) then
        return '{"ok":false,"code":"proof_mismatch"}'; end if;
      expected_digest=encode(sha256(convert_to(
        jsonb_build_array(p_actor,p_tenant,p_row,p_version)::text,'UTF8')),'hex');
      if p_key is null or p_key !~ '^[a-zA-Z0-9:_-]{1,128}$'
        or p_digest is distinct from expected_digest then return '{"ok":false,"code":"invalid"}'; end if;
      select * into old from b2a.receipts where tenant_id=p.tenant_id and actor_id=p.actor_id and command='withdraw_finance' and key=p_key;
      if old.key is not null then
        if old.payload_digest is distinct from p_digest then return '{"ok":false,"code":"conflict"}'; end if;
        return old.result;
      end if;
      if exists (select from b2a.finance_versions t where t.tenant_id=v.tenant_id
        and t.legal_entity_id=v.legal_entity_id and t.list_id=v.list_id
        and t.import_row_id=v.import_row_id and t.revision=2) then
        return '{"ok":false,"code":"conflict"}'; end if;
      command_id=pg_catalog.gen_random_uuid()::text;
      event_time=greatest(clock_timestamp(),v.occurred_at);
      insert into b2a.finance_versions (${subjectColumns},list_digest,finance_verification_id,revision,predecessor,
        object_version,content_digest,source_handle,recorder_id,recorder_authority,verifier_id,designation_id,designation_revision,source_recorded_at,occurred_at,revoker_id,revoker_designation_id,revoker_designation_revision,reason)
      values (${originalSubject},v.list_digest,v.finance_verification_id,2,1,
        v.object_version,v.content_digest,v.source_handle,v.recorder_id,v.recorder_authority,
        v.verifier_id,v.designation_id,v.designation_revision,v.source_recorded_at,event_time,p.actor_id,d.id,d.revision,'proof_withdrawn');
      insert into b2a.row_versions (${subjectColumns},list_digest,finance_verification_id,finance_revision,
        list_revision,row_revision,predecessor,occurred_at,agreement_version_id,reason)
      select ${originalSubject},v.list_digest,v.finance_verification_id,1,1,2,1,
        greatest(event_time,r.occurred_at),r.agreement_version_id,'proof_withdrawn'
      from b2a.row_versions r where r.tenant_id=v.tenant_id and r.legal_entity_id=v.legal_entity_id
        and r.list_id=v.list_id and r.import_row_id=v.import_row_id
        and r.finance_verification_id=v.finance_verification_id and r.row_revision=1
        and not exists (select from b2a.row_versions t where t.tenant_id=r.tenant_id
          and t.legal_entity_id=r.legal_entity_id and t.list_id=r.list_id
          and t.import_row_id=r.import_row_id and t.row_revision=2);
      result=jsonb_build_object('ok',true,'commandId',command_id,'status','revoked','versionId',v.finance_verification_id);
      insert into b2a.receipts values (p.actor_id,'withdraw_finance',p_key,p_digest,result,p.tenant_id);
      insert into b2a.audit values (command_id,'withdraw_finance',p.actor_id,v.import_row_id,'revoked','proof_withdrawn');
      set constraints all immediate;
      return result;
    exception when others then return '{"ok":false,"code":"invalid"}';
    end $$;
    alter function b2a.withdraw_finance(text,text,text,text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.withdraw_finance(text,text,text,text,text,text,text) from public;
  `);
  });
}
