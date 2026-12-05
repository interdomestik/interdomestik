import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { listProjection } from './command-projections.test-support';

import { quoteIdentifier } from '../../../../database/test/rls-test-connection';
import { subjectColumns } from './command-schema.test-support';
import { installDecisionConsistency } from './decision-consistency.test-support';

assert.ok(process.env.VITEST, 'B2a decision SQL requires the test runner');

export async function installDecisionCommands(client: postgres.Sql, owner: string) {
  return client.begin(async db => {
    const rowColumns = subjectColumns
      .split(',')
      .map(name => 'proof_row.' + name.trim())
      .join(',');
    await db.unsafe(`
    create table b2a.agreements (list_id text primary key, tenant_id text not null, legal_entity_id text not null,
      list_digest text not null, sponsor_id text not null, term_id text not null, contract_year_id text not null,
      version_id text not null, revision integer not null, digest text not null,
      signed boolean not null, approved boolean not null, withdrawn boolean not null,
      starts_on date not null, ends_before date not null, approver_id text not null,
      decision_id text not null, decided_at timestamptz not null);
    alter table b2a.agreements enable row level security;
    alter table b2a.agreements force row level security;
    create policy b2a_command_read on b2a.agreements for select to ${quoteIdentifier(owner)} using (true);
    grant select (list_id,tenant_id,legal_entity_id,list_digest,sponsor_id,term_id,contract_year_id,version_id,revision,digest,
      signed,approved,withdrawn,starts_on,ends_before,approver_id,decision_id,decided_at) on b2a.agreements to ${quoteIdentifier(owner)};
    create table b2a.address_mappings (list_id text not null, import_row_id text primary key,
      tenant_id text not null, legal_entity_id text not null, list_digest text not null,
      member_user_id text not null, upload_key text not null, upload_fingerprint text not null,
      canonicalization_version text not null, version text not null, approved_source_version text not null,
      confirmer_id text not null, confirmed_at timestamptz not null, withdrawn boolean not null default false);
    alter table b2a.address_mappings enable row level security;
    alter table b2a.address_mappings force row level security;
    create policy b2a_command_read on b2a.address_mappings for select to ${quoteIdentifier(owner)} using (true);
    grant select (list_id,import_row_id,tenant_id,legal_entity_id,list_digest,member_user_id,upload_key,upload_fingerprint,
      canonicalization_version,version,approved_source_version,confirmer_id,confirmed_at,withdrawn)
      on b2a.address_mappings to ${quoteIdentifier(owner)};
    create table b2a.admitted_address_versions (like b2a.address_mappings including defaults including constraints);
    alter table b2a.admitted_address_versions add primary key (tenant_id,list_id,import_row_id);
    alter table b2a.admitted_address_versions enable row level security;
    alter table b2a.admitted_address_versions force row level security;
    create policy b2a_command_seal on b2a.admitted_address_versions to ${quoteIdentifier(owner)} using (true) with check (true);
    grant select (list_id,import_row_id,tenant_id,legal_entity_id,list_digest,member_user_id,upload_key,upload_fingerprint,
      canonicalization_version,version,approved_source_version,confirmer_id,confirmed_at,withdrawn),
      insert (list_id,import_row_id,tenant_id,legal_entity_id,list_digest,member_user_id,upload_key,upload_fingerprint,
      canonicalization_version,version,approved_source_version,confirmer_id,confirmed_at,withdrawn)
      on b2a.admitted_address_versions to ${quoteIdentifier(owner)};
    create function b2a.principal(p_actor text,p_tenant text,p_token text) returns b2a.principals
    language plpgsql security invoker set search_path=pg_catalog as $$
    declare p b2a.principals;
    begin
      select * into p from b2a.principals where login=session_user and login_oid=(select usesysid from pg_stat_activity where pid=pg_backend_pid()) and exists(select from pg_roles where oid=login_oid and rolname=session_user);
      if p_actor is null or p_tenant is null or p_token is null or p_actor='' or p_tenant='' or p_token=''
        or p.actor_id is distinct from p_actor or p.tenant_id is distinct from p_tenant
        or p.session_token is distinct from p_token or p.expires_at<=clock_timestamp()
        or not exists (select from public."user" u where u.id=p.actor_id and u.tenant_id=p.tenant_id and u.role=p.role_name) then
        return null;
      end if;
      return p;
    end $$;
    create function b2a.decision(p_actor text,p_tenant text,p_token text,p_list text,p_key text,p_digest text,p_approve boolean,p_reason text)
    returns jsonb language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare p b2a.principals; anchor record; l record;
      assignment record; old b2a.receipts; command_id text; outcome jsonb;
      v b2a.finance_versions; row_count integer; list_count integer; decision_time timestamptz;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      if (p_approve and p_reason is not null) or (not p_approve and p_reason is distinct from 'source_rejected') then return '{"ok":false,"code":"invalid"}'; end if;
      p=b2a.principal(p_actor,p_tenant,p_token);
      if p.actor_id is null or p.role_name<>'tenant_admin' then return '{"ok":false,"code":"forbidden"}'; end if;
      select ${listProjection} into anchor from public.membership_import_lists source_list where id=p_list and tenant_id=p.tenant_id;
      if anchor.id is null then return '{"ok":false,"code":"forbidden"}'; end if;
      select count(*) into list_count from public.membership_import_lists where tenant_id=p.tenant_id
        and upload_key=anchor.upload_key and upload_fingerprint=anchor.upload_fingerprint;
      if list_count<>anchor.upload_list_count or anchor.upload_position<>1 or exists (
        select from public.membership_import_lists x where x.tenant_id=p.tenant_id and x.upload_key=anchor.upload_key
          and (x.upload_fingerprint<>anchor.upload_fingerprint or x.upload_list_count<>anchor.upload_list_count)) then
        return '{"ok":false,"code":"invalid"}'; end if;
      for l in select ${listProjection} from public.membership_import_lists source_list where tenant_id=p.tenant_id and upload_key=anchor.upload_key order by id loop
        select a.id into assignment from public.membership_import_assignments a where a.tenant_id=p.tenant_id
          and a.legal_entity_id=l.legal_entity_id and a.staff_user_id=p.actor_id and a.capacity='decision'
          and a.approved_by<>p.actor_id and a.valid_from<=clock_timestamp() and a.valid_until>clock_timestamp() and a.revoked_at is null
          and ((l.origin='prior_paid_individual' and a.source_key=l.source_key)
            or (l.origin='prior_paid_company' and a.sponsor_id=l.sponsor_id));
        if assignment.id is null or p.actor_id=l.submitted_by or p.actor_id=l.verified_by
          or not b2a.has_lock('authority:'||assignment.id,'ShareLock')
          or not b2a.has_lock(b2a.root_key(l.tenant_id,l.id),'ExclusiveLock') then return '{"ok":false,"code":"forbidden"}'; end if;
      end loop;
      if p_key is null or p_key !~ '^[a-zA-Z0-9:_-]{1,128}$' or p_digest is distinct from
        encode(sha256(convert_to((case when p_approve then jsonb_build_array(p_actor,p_tenant,p_list,true) else jsonb_build_array(p_actor,p_tenant,p_list,false,p_reason) end)::text,'UTF8')),'hex') then
        return '{"ok":false,"code":"invalid"}'; end if;
      select * into old from b2a.receipts where tenant_id=p.tenant_id and actor_id=p.actor_id and command=case when p_approve then 'approve' else 'reject' end and key=p_key;
      if old.key is not null then
        if old.payload_digest is distinct from p_digest then return '{"ok":false,"code":"conflict"}'; end if;
        if exists (select from public.membership_prior_paid_list_revisions r where r.tenant_id=p.tenant_id and r.revision=2 and exists (select from public.membership_import_lists x where x.id=r.list_id and x.tenant_id=p.tenant_id and x.upload_key=anchor.upload_key)) then
          return old.result || '{"status":"revoked"}'::jsonb;
        end if;
        return old.result;
      end if;
      if exists (select from public.membership_import_lists x where x.tenant_id=p.tenant_id and x.upload_key=anchor.upload_key and
        (x.decision is not null or exists (select from public.membership_prior_paid_list_revisions r where r.tenant_id=x.tenant_id and r.list_id=x.id))) then return '{"ok":false,"code":"terminal"}'; end if;
      command_id=gen_random_uuid()::text;
      for l in select ${listProjection} from public.membership_import_lists source_list where tenant_id=p.tenant_id and upload_key=anchor.upload_key order by id loop
        if l.decision is not null or exists (select from public.membership_prior_paid_list_revisions x
          where x.tenant_id=l.tenant_id and x.list_id=l.id) then return '{"ok":false,"code":"terminal"}'; end if;
        if p_approve then
          if l.origin not in ('prior_paid_individual','prior_paid_company') then raise check_violation; end if;
          if l.origin='prior_paid_company' and not exists (select from b2a.agreements a
            where (a.tenant_id,a.legal_entity_id,a.list_id,a.list_digest,a.sponsor_id,a.term_id,a.contract_year_id)=
              (l.tenant_id,l.legal_entity_id,l.id,l.digest,l.sponsor_id,l.term_id,l.contract_year_id)
              and a.version_id<>'' and a.digest ~ '^[a-f0-9]{64}$' and a.revision>0 and (l.commercial_revision is null or l.commercial_revision=a.revision)
              and a.signed and a.approved and not a.withdrawn and a.approver_id<>'' and a.decision_id<>''
              and isfinite(a.decided_at) and a.decided_at<=clock_timestamp() and isfinite(a.starts_on) and isfinite(a.ends_before)
              and a.starts_on<a.ends_before and not exists (select from public.membership_import_rows r where r.list_id=l.id
                and (r.source_paid_through<a.starts_on or r.source_paid_through>=a.ends_before))) then raise check_violation; end if;
          select count(*) into row_count from public.membership_import_rows r where r.tenant_id=l.tenant_id and r.list_id=l.id;
          if row_count<>l.row_count then raise check_violation; end if;
          for v in select f.* from b2a.finance_versions f where f.tenant_id=l.tenant_id and f.list_id=l.id and f.revision=1 loop
            if exists (select from b2a.finance_versions t where t.tenant_id=v.tenant_id and t.list_id=v.list_id and t.import_row_id=v.import_row_id and t.revision=2)
              or v.source_paid_through<(clock_timestamp() at time zone 'Europe/Skopje')::date
              or not exists (select from b2a.sources s where s.handle=v.source_handle and s.state='available'
                and s.object_version=v.object_version and s.content_digest=v.content_digest and s.recorder_id=v.recorder_id
                and s.recorder_authority=v.recorder_authority and s.recorded_at=v.source_recorded_at
                and exists(select from b2a.finance_designations d where d.id=v.designation_id and d.revision=v.designation_revision and d.actor_id=v.verifier_id))
              or not exists (select from public.membership_import_rows r where (r.tenant_id,r.legal_entity_id,r.list_id,r.id,r.member_user_id,r.source_paid_through)=
                (v.tenant_id,v.legal_entity_id,v.list_id,v.import_row_id,v.member_user_id,v.source_paid_through) and r.identity_released_at is null and r.fulfillment_state='pending')
              or not exists (select from b2a.address_mappings m where (m.tenant_id,m.legal_entity_id,m.list_id,m.list_digest,m.import_row_id,m.member_user_id,
                m.upload_key,m.upload_fingerprint,m.canonicalization_version)=(v.tenant_id,v.legal_entity_id,v.list_id,v.list_digest,v.import_row_id,v.member_user_id,
                l.upload_key,l.upload_fingerprint,l.canonicalization_version) and not m.withdrawn and m.version<>'' and m.approved_source_version<>''
                and m.confirmer_id<>'' and isfinite(m.confirmed_at) and m.confirmed_at<=clock_timestamp()
                and exists (select from b2a.admitted_address_versions admitted where admitted.tenant_id=m.tenant_id and admitted.list_id=m.list_id
                  and admitted.import_row_id=m.import_row_id and to_jsonb(admitted)=to_jsonb(m))) then
              raise check_violation;
            end if;
          end loop;
          if (select count(*) from b2a.finance_versions f where f.tenant_id=l.tenant_id and f.list_id=l.id and f.revision=1)<>row_count then raise check_violation; end if;
          decision_time=clock_timestamp();
          update public.membership_import_lists set decision='approved',decided_by=p.actor_id,decided_at=decision_time,decided_digest=digest where id=l.id;
          insert into public.membership_prior_paid_list_revisions (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,actor_user_id,occurred_at)
            values (l.tenant_id,l.legal_entity_id,l.id,l.origin,l.digest,1,'approved',p.actor_id,decision_time);
          insert into b2a.row_versions (${subjectColumns},list_digest,finance_verification_id,finance_revision,list_revision,row_revision,occurred_at,agreement_version_id)
            select ${rowColumns},proof_row.list_digest,proof_row.finance_verification_id,1,1,1,clock_timestamp(),case when l.origin='prior_paid_individual' then 'individual' else (select a.version_id from b2a.agreements a where a.list_id=l.id) end
              from b2a.finance_versions proof_row where proof_row.tenant_id=l.tenant_id and proof_row.list_id=l.id and proof_row.revision=1;
        else
          update public.membership_import_lists set decision='rejected',decided_by=p.actor_id,decided_at=clock_timestamp(),decided_digest=digest where id=l.id;
        end if;
      end loop;
      outcome=jsonb_build_object('ok',true,'commandId',command_id,'status',case when p_approve then 'approved' else 'rejected' end,'versionId',command_id);
      insert into b2a.receipts values (p.actor_id,case when p_approve then 'approve' else 'reject' end,p_key,p_digest,outcome,p.tenant_id);
      insert into b2a.audit values (command_id,case when p_approve then 'approve' else 'reject' end,p.actor_id,anchor.id,case when p_approve then 'approved' else 'rejected' end,p_reason);
      set constraints all immediate;
      return outcome;
    exception when others then return '{"ok":false,"code":"invalid"}'; end $$;
  `);
    const functions = [
      'principal(text,text,text)',
      'decision(text,text,text,text,text,text,boolean,text)',
    ];
    for (const signature of functions)
      await db.unsafe(
        `alter function b2a.${signature} owner to ${quoteIdentifier(owner)}; revoke all on function b2a.${signature} from public`
      );
    await db.unsafe(`create function b2a.approve_list(actor text,tenant text,token text,list text,key text,digest text)
    returns jsonb language sql security definer set search_path=pg_catalog set row_security=on
    as $$select b2a.decision(actor,tenant,token,list,key,digest,true,null)$$;
    alter function b2a.approve_list(text,text,text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.approve_list(text,text,text,text,text,text) from public;
    create function b2a.reject_list(actor text,tenant text,token text,list text,reason text,key text,digest text)
    returns jsonb language sql security definer set search_path=pg_catalog set row_security=on
    as $$select b2a.decision(actor,tenant,token,list,key,digest,false,reason)$$;
    alter function b2a.reject_list(text,text,text,text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.reject_list(text,text,text,text,text,text,text) from public`);
    await db.unsafe(`grant select (id,tenant_id,legal_entity_id,staff_user_id,capacity,source_key,sponsor_id,approved_by,valid_from,valid_until,revoked_at)
    on public.membership_import_assignments to ${quoteIdentifier(owner)};
    create policy b2a_command_read on public.membership_import_assignments for select to ${quoteIdentifier(owner)} using(true)`);
    await installDecisionConsistency(db);
    await db`grant update (decision,decided_by,decided_at,decided_digest) on public.membership_import_lists to ${db(owner)}`;
    await db.unsafe(`create policy b2a_command_decide on public.membership_import_lists for update to ${quoteIdentifier(owner)} using (true) with check (true);
    grant insert (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,predecessor_revision,actor_user_id,occurred_at,reason_code)
      on public.membership_prior_paid_list_revisions to ${quoteIdentifier(owner)};
    create policy b2a_command_append on public.membership_prior_paid_list_revisions for insert to ${quoteIdentifier(owner)} with check (true)`);
  });
}
