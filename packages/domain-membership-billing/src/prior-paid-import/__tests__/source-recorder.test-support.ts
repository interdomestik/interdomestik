import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TenantAuthority } from '../../../../database/src/tenant-authority';
import { openDisposableClient } from '../../../../database/src/disposable-client';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../database/test/rls-test-connection';
import type { Sql } from './commands.fixture';
import { commandAuthority, registeredCommandMatches } from './registered-authority.test-support';

assert.ok(process.env.VITEST, 'B2a source recording requires the test runner');
export type SourceRecording = {
  rowId: string;
  handle: string;
  objectVersion: string;
  contentDigest: string;
};
export type SourceRecorder = {
  client: Sql;
  login: string;
  actor: string;
  owner: string;
  grantId: string;
  authority: TenantAuthority;
  record: (
    input: SourceRecording
  ) => Promise<{ ok: boolean; code?: string; status?: string; versionId?: string }>;
};

async function installRecorder(client: Sql, owner: string) {
  return client.begin(async db => {
    await db.unsafe(`
    create table if not exists b2a.source_recorder_principals (login name primary key,
      actor_id text not null,tenant_id text not null,role_name text not null,expires_at timestamptz not null,login_oid oid not null default 0);
    drop trigger if exists b2a_stamp_login on b2a.source_recorder_principals;
    create trigger b2a_stamp_login before insert on b2a.source_recorder_principals for each row execute function b2a.stamp_login_identity();
    create table if not exists b2a.source_recorder_grants (id text primary key,actor_id text not null,
      tenant_id text not null,legal_entity_id text not null,target_kind text not null,target_id text not null,
      issuer_id text not null,revision integer not null check(revision=1),valid_from timestamptz not null,
      valid_until timestamptz not null,revoked boolean not null default false,
      check(issuer_id<>actor_id and isfinite(valid_from) and isfinite(valid_until) and valid_from<valid_until));
    create unique index if not exists b2a_sources_recorder_version on b2a.sources
      (tenant_id,legal_entity_id,list_id,import_row_id,object_version);
    create function b2a.record_source(p_row text,p_handle text,p_version text,p_digest text) returns jsonb
    language plpgsql security definer set search_path=pg_catalog set row_security=on as $$
    declare principal b2a.source_recorder_principals; grant_row b2a.source_recorder_grants;
      source_row record; existing b2a.sources;
    begin
      select * into principal from b2a.source_recorder_principals where login=session_user and login_oid=(select usesysid from pg_stat_activity where pid=pg_backend_pid()) and exists(select from pg_roles where oid=login_oid and rolname=session_user);
      if principal.actor_id is null or principal.tenant_id='' or principal.role_name<>'staff'
        or principal.expires_at<=clock_timestamp() or not exists(select from public."user" u
          where u.id=principal.actor_id and u.tenant_id=principal.tenant_id and u.role=principal.role_name)
        then return '{"ok":false,"code":"forbidden"}'; end if;
      if p_row is null or p_handle is null or p_version is null or p_digest is null or p_row=''
        or p_handle !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
        or p_version !~ '^[a-zA-Z0-9:_-]{1,128}$' or p_digest !~ '^[a-f0-9]{64}$'
        then return '{"ok":false,"code":"invalid"}'; end if;
      select r.tenant_id,r.legal_entity_id,r.list_id,r.origin,r.id,r.member_user_id,r.member_verified_at,
        r.evidence_class,r.evidence_ref,r.source_paid_through,l.digest,l.source_key,l.contract_year_id
        into source_row from public.membership_import_rows r join public.membership_import_lists l
        on (l.tenant_id,l.legal_entity_id,l.id,l.origin)=(r.tenant_id,r.legal_entity_id,r.list_id,r.origin)
        where r.id=p_row and r.tenant_id=principal.tenant_id and r.member_user_id is not null
          and r.member_verified_at is not null and r.member_verified_at<=clock_timestamp()
          and r.evidence_class in ('invoice','receipt') and r.identity_released_at is null
          and r.fulfillment_state='pending' and l.decision is null;
      if source_row.id is null then return '{"ok":false,"code":"proof_unavailable"}'; end if;
      select * into grant_row from b2a.source_recorder_grants g where g.actor_id=principal.actor_id
        and g.tenant_id=principal.tenant_id and g.legal_entity_id=source_row.legal_entity_id
        and g.issuer_id<>principal.actor_id and g.revision=1 and not g.revoked
        and g.valid_from<=clock_timestamp() and g.valid_until>clock_timestamp()
        and ((source_row.origin='prior_paid_individual' and g.target_kind='individual_source' and g.target_id=source_row.source_key)
          or (source_row.origin='prior_paid_company' and g.target_kind='company_year' and g.target_id=source_row.contract_year_id));
      if grant_row.id is null then return '{"ok":false,"code":"forbidden"}'; end if;
      select * into existing from b2a.sources where handle=p_handle;
      if existing.handle is not null then
        if (existing.tenant_id,existing.legal_entity_id,existing.list_id,existing.origin,existing.import_row_id,
          existing.member_user_id,existing.member_verified_at,existing.evidence_class,existing.evidence_ref,
          existing.source_paid_through,existing.list_digest,existing.object_version,existing.content_digest,
          existing.recorder_id,existing.recorder_authority,existing.target_kind,existing.target_id)
          is distinct from (source_row.tenant_id,source_row.legal_entity_id,source_row.list_id,source_row.origin,source_row.id,
          source_row.member_user_id,source_row.member_verified_at,source_row.evidence_class,source_row.evidence_ref,
          source_row.source_paid_through,source_row.digest,p_version,p_digest,principal.actor_id,grant_row.id,grant_row.target_kind,grant_row.target_id)
          then return '{"ok":false,"code":"conflict"}'; end if;
        if existing.state<>'available' then return '{"ok":false,"code":"proof_unavailable"}'; end if;
        return jsonb_build_object('ok',true,'status','recorded','versionId',p_handle);
      end if;
      insert into b2a.sources (tenant_id,legal_entity_id,list_id,origin,import_row_id,member_user_id,member_verified_at,
        evidence_class,evidence_ref,source_paid_through,list_digest,handle,object_version,content_digest,
        recorder_id,recorder_authority,recorded_at,target_kind,target_id)
        values(source_row.tenant_id,source_row.legal_entity_id,source_row.list_id,source_row.origin,source_row.id,
          source_row.member_user_id,source_row.member_verified_at,source_row.evidence_class,source_row.evidence_ref,
          source_row.source_paid_through,source_row.digest,p_handle,p_version,p_digest,principal.actor_id,grant_row.id,
          clock_timestamp(),grant_row.target_kind,grant_row.target_id);
      return jsonb_build_object('ok',true,'status','recorded','versionId',p_handle);
    exception when unique_violation then return '{"ok":false,"code":"conflict"}';
      when others then return '{"ok":false,"code":"invalid"}'; end $$;
    alter function b2a.record_source(text,text,text,text) owner to ${quoteIdentifier(owner)};
    revoke all on function b2a.record_source(text,text,text,text) from public;
    grant usage on schema b2a,public to ${quoteIdentifier(owner)};
    grant select(id,tenant_id,role) on public."user" to ${quoteIdentifier(owner)};
    grant select(tenant_id,legal_entity_id,id,origin,digest,source_key,contract_year_id,decision) on public.membership_import_lists to ${quoteIdentifier(owner)};
    grant select(tenant_id,legal_entity_id,list_id,origin,id,member_user_id,member_verified_at,evidence_class,evidence_ref,
      source_paid_through,identity_released_at,fulfillment_state) on public.membership_import_rows to ${quoteIdentifier(owner)};
    create policy ${quoteIdentifier(owner + '_source_read')} on public.membership_import_lists for select to ${quoteIdentifier(owner)} using(true);
    create policy ${quoteIdentifier(owner + '_row_read')} on public.membership_import_rows for select to ${quoteIdentifier(owner)} using(true);
    create policy ${quoteIdentifier(owner + '_user_read')} on public."user" for select to ${quoteIdentifier(owner)} using(true);
    create policy ${quoteIdentifier(owner + '_source_append')} on b2a.sources to ${quoteIdentifier(owner)} using(true) with check(true);
  `);
    for (const table of ['source_recorder_principals', 'source_recorder_grants']) {
      const columns = await db<
        { attname: string }[]
      >`select attname from pg_attribute where attrelid=${'b2a.' + table}::regclass and attnum>0 and not attisdropped`;
      await db.unsafe(`alter table b2a.${table} enable row level security; alter table b2a.${table} force row level security;
      revoke all on b2a.${table} from public;
      create policy ${quoteIdentifier(owner + '_read')} on b2a.${table} for select to ${quoteIdentifier(owner)} using(true);
      grant select(${columns.map(c => quoteIdentifier(c.attname)).join(',')}) on b2a.${table} to ${quoteIdentifier(owner)}`);
    }
    const sourceColumns = [
      'tenant_id',
      'legal_entity_id',
      'list_id',
      'origin',
      'import_row_id',
      'member_user_id',
      'member_verified_at',
      'evidence_class',
      'evidence_ref',
      'source_paid_through',
      'list_digest',
      'handle',
      'object_version',
      'content_digest',
      'recorder_id',
      'recorder_authority',
      'recorded_at',
      'target_kind',
      'target_id',
    ];
    await db.unsafe(`grant select(${[...sourceColumns, 'state'].map(quoteIdentifier).join(',')}),
    insert(${sourceColumns.map(quoteIdentifier).join(',')}) on b2a.sources to ${quoteIdentifier(owner)}`);
  });
}

export async function withSourceRecorder(
  db: Sql,
  tenant: string,
  legalEntity: string,
  target: { kind: 'individual_source' | 'company_year'; id: string },
  issuerActor: string,
  work: (recorder: SourceRecorder) => Promise<void>
) {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const owner = 'b2a_source_owner_' + suffix;
  const login = 'b2a_recorder_' + suffix;
  const actor = randomUUID(),
    grantId = randomUUID(),
    password = randomUUID();
  let client: Sql | undefined;
  await db.unsafe(
    `create role ${quoteIdentifier(owner)} nologin noinherit nosuperuser nobypassrls nocreaterole nocreatedb`
  );
  try {
    await installRecorder(db, owner);
    await db.unsafe(
      `create role ${quoteIdentifier(login)} login noinherit nosuperuser nobypassrls nocreaterole nocreatedb password ${quoteSqlLiteral(password)}`
    );
    try {
      await db`insert into public."user" (id,tenant_id,name,email,"emailVerified",role,"createdAt","updatedAt")
        values(${actor},${tenant},'Synthetic evidence recorder',${actor + '@example.test'},true,'staff',now(),now())`;
      await db`insert into b2a.source_recorder_principals values(${login},${actor},${tenant},'staff',now()+interval '1 day')`;
      await db`insert into b2a.source_recorder_grants values(${grantId},${actor},${tenant},${legalEntity},
        ${target.kind},${target.id},${issuerActor},1,now()-interval '1 day',now()+interval '1 day',false)`;
      await db`grant usage on schema b2a to ${db(login)}`;
      await db`grant execute on function b2a.record_source(text,text,text,text) to ${db(login)}`;
      const [{ database }] = await db`select current_database() database`;
      const url = new URL(process.env.DATABASE_URL!);
      url.pathname = '/' + database;
      url.username = login;
      url.password = password;
      client = openDisposableClient(url.toString(), {
        applicationName: 'b2a_source_recorder',
        max: 2,
      });
      const authority = commandAuthority(tenant, actor, 'staff');
      const record = async (input: SourceRecording) => {
        if (!registeredCommandMatches(authority, tenant, actor, 'staff'))
          return { ok: false, code: 'forbidden' };
        const [{ result }] =
          await client!`select b2a.record_source(${input.rowId},${input.handle},${input.objectVersion},${input.contentDigest}) result`;
        return result as { ok: boolean; code?: string; status?: string; versionId?: string };
      };
      await work({ client, login, actor, owner, grantId, authority, record });
    } finally {
      await client?.end({ timeout: 2 });
      await db.unsafe(
        `drop owned by ${quoteIdentifier(login)}; drop role ${quoteIdentifier(login)}`
      );
    }
  } finally {
    await db.unsafe(`drop owned by ${quoteIdentifier(owner)}; drop role ${quoteIdentifier(owner)}`);
  }
}

export function recordSource(
  recorder: SourceRecorder,
  rowId: string,
  handle: string,
  objectVersion = 'synthetic-object-v1',
  contentDigest = 'a'.repeat(64)
) {
  return recorder.record({ rowId, handle, objectVersion, contentDigest });
}
