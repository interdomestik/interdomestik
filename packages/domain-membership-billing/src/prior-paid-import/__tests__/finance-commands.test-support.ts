import assert from 'node:assert/strict';
import type postgres from 'postgres';

import { quoteIdentifier } from '../../../../database/test/rls-test-connection';
import { subjectColumns } from './command-schema.test-support';
import { installLockProtocol } from './lock-protocol.test-support';

assert.ok(process.env.VITEST, 'B2a command SQL requires the test runner');

export async function installFinanceCommands(client: postgres.Sql, owner: string) {
  return client.begin(async db => {
    const sourceSubject = subjectColumns
      .split(',')
      .map(name => 's.' + name.trim())
      .join(',');
    await installLockProtocol(db, owner);
    await db.unsafe(`
    create function b2a.verify_finance(p_actor text,p_tenant text,p_token text,p_row text,p_handle text,p_key text,p_digest text)
    returns jsonb language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare p b2a.principals; s b2a.sources; d b2a.finance_designations; old b2a.receipts;
      command_id text; result jsonb; failed_constraint text;
    begin
      if current_setting('transaction_isolation') <> 'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      select * into p from b2a.principals where login=session_user and login_oid=(select usesysid from pg_stat_activity where pid=pg_backend_pid()) and exists(select from pg_roles where oid=login_oid and rolname=session_user);
      if p.actor_id is null or p_actor is null or p_tenant is null or p_token is null
        or p_actor='' or p_tenant='' or p_token=''
        or p.actor_id is distinct from p_actor or p.tenant_id is distinct from p_tenant or p.session_token is distinct from p_token
        or p.expires_at<=clock_timestamp() or p.role_name<>'staff' or not exists (select from public."user" u
          where u.id=p.actor_id and u.tenant_id=p.tenant_id and u.role=p.role_name) then
        return '{"ok":false,"code":"forbidden"}'; end if;
      select * into s from b2a.sources where handle=p_handle;
      if s.handle is null or s.state<>'available' then return '{"ok":false,"code":"proof_unavailable"}'; end if;
      if s.tenant_id<>p.tenant_id or s.import_row_id<>p_row then return '{"ok":false,"code":"proof_mismatch"}'; end if;
      if s.recorder_id=p.actor_id then return '{"ok":false,"code":"forbidden"}'; end if;
      select * into d from b2a.finance_designations where actor_id=p.actor_id and tenant_id=p.tenant_id
        and legal_entity_id=s.legal_entity_id and target_kind=s.target_kind and target_id=s.target_id
        and valid_from<=clock_timestamp() and valid_until>clock_timestamp() and not revoked;
      if d.id is null then return '{"ok":false,"code":"forbidden"}'; end if;
      if not b2a.has_lock('authority:'||d.id,'ShareLock') or
        not b2a.has_lock(b2a.root_key(s.tenant_id,s.list_id),'ExclusiveLock') then
        return '{"ok":false,"code":"forbidden"}'; end if;
      if s.source_paid_through<(clock_timestamp() at time zone 'Europe/Skopje')::date then return '{"ok":false,"code":"expired"}'; end if;
      if s.recorded_at>clock_timestamp() or s.member_verified_at>clock_timestamp() then return '{"ok":false,"code":"proof_unavailable"}'; end if;
      if not exists (select from public.membership_import_rows r join public.membership_import_lists l
        on l.id=r.list_id and l.tenant_id=r.tenant_id and l.legal_entity_id=r.legal_entity_id
        where (r.tenant_id,r.legal_entity_id,r.list_id,r.origin,r.id,r.member_user_id,r.member_verified_at,r.evidence_class,r.evidence_ref,r.source_paid_through)
          = (${sourceSubject}) and l.digest=s.list_digest and ((s.origin='prior_paid_individual' and s.target_kind='individual_source' and s.target_id=l.source_key)
          or (s.origin='prior_paid_company' and s.target_kind='company_year' and s.target_id=l.contract_year_id)) and r.identity_released_at is null and r.fulfillment_state='pending') then
        return '{"ok":false,"code":"proof_mismatch"}'; end if;
      select * into old from b2a.receipts where tenant_id=p.tenant_id and actor_id=p.actor_id and command='verify' and key=p_key;
      if old.key is not null then
        if old.payload_digest is distinct from p_digest or p_digest is distinct from encode(sha256(convert_to(jsonb_build_array(p_actor,p_tenant,p_row,p_handle)::text,'UTF8')),'hex') then return '{"ok":false,"code":"conflict"}'; end if;
        if exists (select from b2a.finance_versions v where v.tenant_id=s.tenant_id and v.legal_entity_id=s.legal_entity_id
          and v.list_id=s.list_id and v.import_row_id=s.import_row_id and v.revision=2)
          or exists (select from public.membership_prior_paid_list_revisions r where r.tenant_id=s.tenant_id and r.list_id=s.list_id and r.revision=2) then
          return old.result || '{"status":"revoked"}'::jsonb;
        end if;
        return old.result;
      end if;
      if p_key is null or p_digest is null or p_digest <> encode(sha256(convert_to(jsonb_build_array(p_actor,p_tenant,p_row,p_handle)::text,'UTF8')),'hex') or p_key !~ '^[a-zA-Z0-9:_-]{1,128}$' then return '{"ok":false,"code":"invalid"}'; end if;
      if exists (select from b2a.finance_versions v where v.tenant_id=s.tenant_id and v.legal_entity_id=s.legal_entity_id
        and v.list_id=s.list_id and v.import_row_id=s.import_row_id) then return '{"ok":false,"code":"conflict"}'; end if;
      if exists (select from public.membership_import_lists l where l.id=s.list_id and l.tenant_id=s.tenant_id and l.decision is not null) then return '{"ok":false,"code":"terminal"}'; end if;
      command_id=pg_catalog.gen_random_uuid()::text;
      insert into b2a.finance_versions (${subjectColumns},list_digest,finance_verification_id,revision,
        object_version,content_digest,source_handle,recorder_id,recorder_authority,verifier_id,designation_id,designation_revision,source_recorded_at,occurred_at)
      values (${sourceSubject},s.list_digest,command_id,1,s.object_version,s.content_digest,s.handle,
        s.recorder_id,s.recorder_authority,p.actor_id,d.id,d.revision,s.recorded_at,clock_timestamp());
      result=jsonb_build_object('ok',true,'commandId',command_id,'status','verified','versionId',command_id);
      insert into b2a.receipts values (p.actor_id,'verify',p_key,p_digest,result,p.tenant_id);
      insert into b2a.audit values (command_id,'verify',p.actor_id,s.import_row_id,'verified');
      set constraints all immediate;
      return result;
    exception when others then
      get stacked diagnostics failed_constraint=CONSTRAINT_NAME;
      insert into b2a.failure_census values (SQLSTATE,coalesce(failed_constraint,''),'verify');
      return '{"ok":false,"code":"invalid"}';
    end $$;
    create function b2a.root_key(tenant text, root text) returns text language sql immutable
      set search_path=pg_catalog as $$select '["wp07:eligibility:source",'||to_json(tenant)::text||','||to_json(root)::text||']'$$;
  `);
    for (const signature of [
      'verify_finance(text,text,text,text,text,text,text)',
      'root_key(text,text)',
    ]) {
      await db.unsafe(`alter function b2a.${signature} owner to ${quoteIdentifier(owner)};
      revoke all on function b2a.${signature} from public`);
    }
    await db`grant select (id,tenant_id,role) on public."user" to ${db(owner)}`;
    for (const table of [
      'user',
      'membership_import_lists',
      'membership_import_rows',
      'membership_prior_paid_list_revisions',
    ]) {
      await db.unsafe(
        `create policy b2a_command_read on public.${quoteIdentifier(table)} for select to ${quoteIdentifier(owner)} using (true)`
      );
    }
    const importReadColumns = {
      membership_import_lists: [
        'id',
        'tenant_id',
        'legal_entity_id',
        'origin',
        'source_key',
        'sponsor_id',
        'term_id',
        'contract_year_id',
        'commercial_revision',
        'upload_key',
        'upload_position',
        'upload_list_count',
        'upload_fingerprint',
        'canonicalization_version',
        'digest',
        'row_count',
        'submitted_by',
        'verified_by',
        'decision',
        'decided_by',
        'decided_at',
        'decided_digest',
      ],
      membership_import_rows: [
        'id',
        'tenant_id',
        'legal_entity_id',
        'list_id',
        'origin',
        'member_user_id',
        'member_verified_at',
        'evidence_class',
        'evidence_ref',
        'source_paid_through',
        'fulfillment_state',
        'identity_released_at',
      ],
    };
    for (const [table, columns] of Object.entries(importReadColumns)) {
      await db.unsafe(`grant select (${columns.map(quoteIdentifier).join(',')})
      on public.${table} to ${quoteIdentifier(owner)}`);
    }
    const revisions = 'membership_prior_paid_list_revisions';
    const columns = await db<{ attname: string }[]>`select attname from pg_attribute
    where attrelid=${'public.' + revisions}::regclass and attnum>0 and not attisdropped`;
    await db.unsafe(`grant select (${columns.map(row => quoteIdentifier(row.attname)).join(',')})
    on public.${revisions} to ${quoteIdentifier(owner)}`);
  });
}
