import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { quoteIdentifier } from '../../../../database/test/rls-test-connection';

assert.ok(process.env.VITEST, 'B2a submission SQL requires the test runner');

export async function installSubmissionCommands(client: postgres.Sql, owner: string) {
  return client.begin(async db => {
    await db.unsafe(`
    create table b2a.preview_receipts (handle text primary key, tenant_id text not null,
      upload_key text not null, fingerprint text not null, list_count integer not null,
      parser_version text not null, canonicalization_version text not null,
      recorder_id text not null, approved_source_version text not null,
      clean boolean not null, withdrawn boolean not null default false);
    create table b2a.preview_lists (handle text not null references b2a.preview_receipts(handle),
      list_id text primary key, tenant_id text not null, legal_entity_id text not null,
      origin text not null, source_key text, sponsor_id text, term_id text, contract_year_id text,
      commercial_revision integer, position integer not null, row_count integer not null,
      digest text not null, template_version text not null, assignment_id text not null,
      unique(handle,position), unique(handle,list_id));
    create table b2a.preview_rows (handle text not null references b2a.preview_receipts(handle),
      import_row_id text primary key, list_id text not null,
      source_row integer not null, member_user_id text not null, member_verified_at timestamptz not null,
      evidence_class text not null, evidence_ref text not null, paid_through date not null,
      seat_id text, seat_slot integer, seat_limit integer, unique(list_id,source_row),
      constraint b2a_preview_row_list_fk foreign key(handle,list_id) references b2a.preview_lists(handle,list_id));

    create function b2a.submit_list(p_actor text,p_tenant text,p_token text,p_handle text,p_key text,p_digest text)
    returns jsonb language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare p b2a.principals; receipt b2a.preview_receipts; item b2a.preview_lists;
      assignment record; previous b2a.receipts;
      command_id text; result jsonb; total_rows integer; failed_constraint text;
    begin
      if current_setting('transaction_isolation')<>'read committed' then return '{"ok":false,"code":"isolation_required"}'; end if;
      p=b2a.principal(p_actor,p_tenant,p_token);
      if p.actor_id is null or p.role_name<>'staff' then return '{"ok":false,"code":"forbidden"}'; end if;
      select * into receipt from b2a.preview_receipts where handle=p_handle and tenant_id=p.tenant_id;
      if receipt.handle is null or not receipt.clean or receipt.withdrawn
        or receipt.parser_version<>'b2a-v1' or receipt.canonicalization_version<>'b2a-v1'
        or receipt.approved_source_version='' or receipt.recorder_id='' then
        return '{"ok":false,"code":"proof_unavailable"}'; end if;
      if receipt.list_count<1 or (select count(*) from b2a.preview_lists l where l.handle=p_handle)<>receipt.list_count
        or not exists(select from b2a.preview_lists l where l.handle=p_handle and l.position=1)
        or exists(select from b2a.preview_lists l where l.handle=p_handle and
          (l.position<1 or l.position>receipt.list_count or l.tenant_id<>receipt.tenant_id)) then
        return '{"ok":false,"code":"invalid"}'; end if;
      if exists(select from b2a.preview_rows r where r.handle=p_handle and not exists
        (select from b2a.preview_lists l where l.handle=p_handle and l.list_id=r.list_id)) then
        return '{"ok":false,"code":"proof_unavailable"}'; end if;
      select count(*) into total_rows from b2a.preview_rows r where r.handle=p_handle;
      if total_rows<1 or total_rows>500 then return '{"ok":false,"code":"invalid"}'; end if;
      for item in select * from b2a.preview_lists where handle=p_handle order by list_id loop
        select a.id into assignment from public.membership_import_assignments a where a.id=item.assignment_id
          and a.tenant_id=p.tenant_id and a.legal_entity_id=item.legal_entity_id and a.staff_user_id=p.actor_id
          and a.capacity='import' and a.approved_by<>p.actor_id and a.revoked_at is null
          and a.valid_from<=clock_timestamp() and a.valid_until>clock_timestamp()
          and ((item.origin='prior_paid_individual' and a.source_key=item.source_key)
            or (item.origin='prior_paid_company' and a.sponsor_id=item.sponsor_id));
        if assignment.id is null or not b2a.has_lock('authority:'||assignment.id,'ShareLock')
          or not b2a.has_lock(b2a.root_key(p.tenant_id,item.list_id),'ExclusiveLock') then
          return '{"ok":false,"code":"forbidden"}'; end if;
        if item.origin not in ('prior_paid_individual','prior_paid_company')
          or item.row_count<1 or item.row_count>500 or item.digest !~ '^[a-f0-9]{64}$'
          or exists (select from b2a.preview_rows r where r.list_id=item.list_id and (r.handle<>p_handle
            or r.source_row<1 or r.source_row>item.row_count or not isfinite(r.member_verified_at)
            or r.member_verified_at>clock_timestamp() or not isfinite(r.paid_through)
            or r.paid_through<(clock_timestamp() at time zone 'Europe/Skopje')::date
            or r.evidence_class not in ('invoice','receipt')
            or not exists (select from public."user" u where u.tenant_id=p.tenant_id and u.id=r.member_user_id)
            or not exists (select from b2a.address_mappings m where
              (m.tenant_id,m.legal_entity_id,m.list_id,m.list_digest,m.import_row_id,m.member_user_id,
                m.upload_key,m.upload_fingerprint,m.canonicalization_version)=
              (p.tenant_id,item.legal_entity_id,item.list_id,item.digest,r.import_row_id,r.member_user_id,
                receipt.upload_key,receipt.fingerprint,receipt.canonicalization_version)
              and not m.withdrawn and m.version<>'' and m.approved_source_version=receipt.approved_source_version
              and m.confirmer_id<>'' and isfinite(m.confirmed_at) and m.confirmed_at<=clock_timestamp()))) then
          return '{"ok":false,"code":"proof_unavailable"}'; end if;
      end loop;
      if p_key is null or p_key !~ '^[a-zA-Z0-9:_-]{1,128}$' or p_digest is distinct from
        encode(sha256(convert_to(jsonb_build_array(p_actor,p_tenant,p_handle)::text,'UTF8')),'hex') then
        return '{"ok":false,"code":"invalid"}'; end if;
      select * into previous from b2a.receipts where tenant_id=p.tenant_id and actor_id=p.actor_id and command='submit' and key=p_key;
      if previous.key is not null then
        if previous.payload_digest<>p_digest then return '{"ok":false,"code":"conflict"}'; end if;
        return previous.result;
      end if;
      if exists(select from public.membership_import_lists l where l.tenant_id=p.tenant_id and l.upload_key=receipt.upload_key)
        then return '{"ok":false,"code":"terminal"}'; end if;
      perform set_config('app.current_access_tenant_id',p.tenant_id,true),
        set_config('app.current_actor_id',p.actor_id,true),set_config('app.current_actor_role','staff',true);
      insert into public.membership_import_lists
        (id,tenant_id,legal_entity_id,origin,source_key,sponsor_id,term_id,contract_year_id,commercial_revision,
          upload_key,upload_position,upload_list_count,upload_fingerprint,template_version,canonicalization_version,
          digest,row_count,submitted_by,submitted_at,verified_by,verified_at)
        select l.list_id,l.tenant_id,l.legal_entity_id,l.origin,l.source_key,l.sponsor_id,l.term_id,l.contract_year_id,l.commercial_revision,
          receipt.upload_key,l.position,receipt.list_count,receipt.fingerprint,l.template_version,receipt.canonicalization_version,
          l.digest,l.row_count,p.actor_id,clock_timestamp(),receipt.recorder_id,clock_timestamp()
        from b2a.preview_lists l where l.handle=p_handle order by l.position;
      insert into public.membership_import_rows
        (id,tenant_id,legal_entity_id,list_id,contract_year_id,origin,source_row,member_user_id,member_verified_at,
          evidence_class,evidence_ref,source_paid_through)
        select r.import_row_id,l.tenant_id,l.legal_entity_id,l.list_id,l.contract_year_id,l.origin,r.source_row,
          r.member_user_id,r.member_verified_at,r.evidence_class,r.evidence_ref,r.paid_through
        from b2a.preview_rows r join b2a.preview_lists l on (l.handle,l.list_id)=(r.handle,r.list_id) where r.handle=p_handle;
      insert into public.sponsor_contract_year_seats
        (id,tenant_id,legal_entity_id,contract_year_id,import_row_id,slot,year_current_limit)
        select r.seat_id,l.tenant_id,l.legal_entity_id,l.contract_year_id,r.import_row_id,r.seat_slot,r.seat_limit
        from b2a.preview_rows r join b2a.preview_lists l on (l.handle,l.list_id)=(r.handle,r.list_id)
        where r.handle=p_handle and l.origin='prior_paid_company' and r.seat_id is not null;
      insert into b2a.admitted_address_versions
        select m.* from b2a.address_mappings m join b2a.preview_rows r on r.import_row_id=m.import_row_id
          join b2a.preview_lists l on (l.handle,l.list_id)=(r.handle,r.list_id)
        where r.handle=p_handle and m.tenant_id=p.tenant_id and m.list_id=l.list_id;
      command_id=gen_random_uuid()::text;
      result=jsonb_build_object('ok',true,'status','pending','commandId',command_id,'versionId',command_id);
      insert into b2a.receipts values(p.actor_id,'submit',p_key,p_digest,result,p.tenant_id);
      insert into b2a.audit values(command_id,'submit',p.actor_id,receipt.upload_key,'pending');
      set constraints all immediate;
      return result;
    exception when others then
      get stacked diagnostics failed_constraint=CONSTRAINT_NAME;
      insert into b2a.failure_census values(SQLSTATE,coalesce(failed_constraint,''),'submit');
      return '{"ok":false,"code":"invalid"}';
    end $$;
    alter function b2a.submit_list(text,text,text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.submit_list(text,text,text,text,text,text) from public;
  `);
    for (const table of ['preview_receipts', 'preview_lists', 'preview_rows']) {
      await db.unsafe(`alter table b2a.${table} enable row level security;
      alter table b2a.${table} force row level security;
      revoke all on b2a.${table} from public;
      create policy b2a_submission_read on b2a.${table} for select to ${quoteIdentifier(owner)} using(true)`);
      const columns = await db<
        { attname: string }[]
      >`select attname from pg_attribute where attrelid=${'b2a.' + table}::regclass and attnum>0 and not attisdropped`;
      await db.unsafe(
        `grant select (${columns.map(c => quoteIdentifier(c.attname)).join(',')}) on b2a.${table} to ${quoteIdentifier(owner)}`
      );
    }
    const insertColumns = {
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
        'template_version',
        'canonicalization_version',
        'digest',
        'row_count',
        'submitted_by',
        'submitted_at',
        'verified_by',
        'verified_at',
      ],
      membership_import_rows: [
        'id',
        'tenant_id',
        'legal_entity_id',
        'list_id',
        'contract_year_id',
        'origin',
        'source_row',
        'member_user_id',
        'member_verified_at',
        'evidence_class',
        'evidence_ref',
        'source_paid_through',
      ],
      sponsor_contract_year_seats: [
        'id',
        'tenant_id',
        'legal_entity_id',
        'contract_year_id',
        'import_row_id',
        'slot',
        'year_current_limit',
      ],
    };
    for (const [table, columns] of Object.entries(insertColumns)) {
      await db.unsafe(`grant insert (${columns.map(c => quoteIdentifier(c)).join(',')}) on public.${table} to ${quoteIdentifier(owner)};
      create policy b2a_submission_insert on public.${table} for insert to ${quoteIdentifier(owner)} with check(true)`);
    }
    await db.unsafe(`grant select (tenant_id,legal_entity_id,import_row_id) on public.sponsor_contract_year_seats to ${quoteIdentifier(owner)};
    create policy b2a_submission_read on public.sponsor_contract_year_seats for select to ${quoteIdentifier(owner)} using(true)`);
  });
}
