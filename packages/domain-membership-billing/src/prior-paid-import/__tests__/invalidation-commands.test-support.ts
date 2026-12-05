import assert from 'node:assert/strict';
import type postgres from 'postgres';

import { quoteIdentifier } from '../../../../database/test/rls-test-connection';
import { subjectColumns } from './command-schema.test-support';

assert.ok(process.env.VITEST, 'B2a invalidation SQL requires the test runner');

export async function installInvalidationCommands(db: postgres.Sql, owner: string) {
  const rowSubject = subjectColumns
    .split(',')
    .map(column => 'row_event.' + column.trim())
    .join(',');
  await db.unsafe(`
    create function b2a.invalidate(p_actor text,p_tenant text,p_token text,p_target text,p_key text,p_digest text,p_row boolean)
    returns jsonb language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare p b2a.principals; source public.membership_import_lists; approval public.membership_prior_paid_list_revisions;
      row_event b2a.row_versions; assignment public.membership_import_assignments; old b2a.receipts;
      command_id text; outcome jsonb; action text; source_id text;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      p=b2a.principal(p_actor,p_tenant,p_token);
      if p.actor_id is null or p.role_name<>'tenant_admin' then return '{"ok":false,"code":"forbidden"}'; end if;
      if p_row then
        select * into row_event from b2a.row_versions where tenant_id=p.tenant_id and import_row_id=p_target and row_revision=1;
        source_id=row_event.list_id;
      else source_id=p_target;
      end if;
      select * into source from public.membership_import_lists where tenant_id=p.tenant_id and id=source_id;
      if source.id is null then return '{"ok":false,"code":"forbidden"}'; end if;
      select * into assignment from public.membership_import_assignments a where a.tenant_id=p.tenant_id and a.legal_entity_id=source.legal_entity_id
        and a.staff_user_id=p.actor_id and a.capacity='decision' and a.approved_by<>p.actor_id
        and a.valid_from<=clock_timestamp() and a.valid_until>clock_timestamp() and a.revoked_at is null
        and ((source.origin='prior_paid_individual' and a.source_key=source.source_key)
          or (source.origin='prior_paid_company' and a.sponsor_id=source.sponsor_id));
      if assignment.id is null or not b2a.has_lock('authority:'||assignment.id,'ShareLock')
        or not b2a.has_lock(b2a.root_key(source.tenant_id,source.id),'ExclusiveLock') then return '{"ok":false,"code":"forbidden"}'; end if;
      action=case when p_row then 'invalidate_row' else 'revoke_list' end;
      if p_key is null or p_key !~ '^[a-zA-Z0-9:_-]{1,128}$' or p_digest is distinct from
        encode(sha256(convert_to(jsonb_build_array(p_actor,p_tenant,p_target,p_row)::text,'UTF8')),'hex') then return '{"ok":false,"code":"invalid"}'; end if;
      select * into old from b2a.receipts where actor_id=p.actor_id and command=action and key=p_key;
      if old.key is not null then
        if old.payload_digest is distinct from p_digest then return '{"ok":false,"code":"conflict"}'; end if;
        return old.result;
      end if;
      select * into approval from public.membership_prior_paid_list_revisions where tenant_id=source.tenant_id and list_id=source.id and revision=1;
      if approval.list_id is null or source.decision is distinct from 'approved' or source.decided_by is distinct from approval.actor_user_id
        or source.decided_at is distinct from approval.occurred_at or source.digest is distinct from approval.digest then return '{"ok":false,"code":"terminal"}'; end if;
      command_id=gen_random_uuid()::text;
      if p_row then
        if exists (select from b2a.row_versions x where x.tenant_id=p.tenant_id and x.import_row_id=p_target and x.row_revision=2) then return '{"ok":false,"code":"conflict"}'; end if;
        insert into b2a.row_versions (${subjectColumns},list_digest,finance_verification_id,finance_revision,list_revision,row_revision,predecessor,occurred_at,reason,agreement_version_id)
          values (${rowSubject},row_event.list_digest,row_event.finance_verification_id,1,1,2,1,greatest(clock_timestamp(),row_event.occurred_at),'member_binding_invalid',row_event.agreement_version_id);
      else
        if exists (select from public.membership_prior_paid_list_revisions x where x.tenant_id=p.tenant_id and x.list_id=source.id and x.revision=2) then return '{"ok":false,"code":"conflict"}'; end if;
        insert into public.membership_prior_paid_list_revisions (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,predecessor_revision,actor_user_id,occurred_at,reason_code)
          values (source.tenant_id,source.legal_entity_id,source.id,source.origin,source.digest,2,'revoked',1,p.actor_id,greatest(clock_timestamp(),approval.occurred_at),'approval_withdrawn');
      end if;
      outcome=jsonb_build_object('ok',true,'commandId',command_id,'status','revoked','versionId',command_id);
      insert into b2a.receipts values (p.actor_id,action,p_key,p_digest,outcome);
      insert into b2a.audit values (command_id,action,p.actor_id,p_target,'revoked');
      set constraints all immediate;
      return outcome;
    exception when others then return '{"ok":false,"code":"invalid"}'; end $$;
    alter function b2a.invalidate(text,text,text,text,text,text,boolean) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.invalidate(text,text,text,text,text,text,boolean) from public;
  `);
  for (const [name, isRow] of [
    ['revoke_list', false],
    ['invalidate_row', true],
  ] as const) {
    await db.unsafe(`create function b2a.${name}(actor text,tenant text,token text,target text,key text,digest text)
      returns jsonb language sql security definer set search_path=pg_catalog set row_security=on
      as $$select b2a.invalidate(actor,tenant,token,target,key,digest,${isRow})$$;
      alter function b2a.${name}(text,text,text,text,text,text) owner to ${quoteIdentifier(owner)};
      revoke all on function b2a.${name}(text,text,text,text,text,text) from public`);
  }
}
