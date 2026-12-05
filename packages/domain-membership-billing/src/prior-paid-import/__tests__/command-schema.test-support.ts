import assert from 'node:assert/strict';
import type postgres from 'postgres';
import { installJournalGuards } from './journal-guards.test-support';
import { quoteIdentifier } from '../../../../database/test/rls-test-connection';

assert.ok(process.env.VITEST, 'B2a fixture SQL requires the test runner');

export const subjectColumns = `tenant_id, legal_entity_id, list_id, origin, import_row_id,
  member_user_id, member_verified_at, evidence_class, evidence_ref, source_paid_through`;
const subjectDefinition = `tenant_id text not null, legal_entity_id text not null, list_id text not null,
  origin text not null, import_row_id text not null, member_user_id text not null,
  member_verified_at timestamptz not null, evidence_class text not null check (evidence_class in ('invoice','receipt')),
  evidence_ref text not null, source_paid_through date not null check (isfinite(source_paid_through)),
  list_digest text not null check (list_digest ~ '^[a-f0-9]{64}$')`;
const rootFk = `foreign key (tenant_id,legal_entity_id,list_id,origin,list_digest)
  references public.membership_import_lists (tenant_id,legal_entity_id,id,origin,digest)`;
const rowFk = `foreign key (${subjectColumns}) references public.membership_import_rows
  (tenant_id,legal_entity_id,list_id,origin,id,member_user_id,member_verified_at,evidence_class,evidence_ref,source_paid_through)`;
const fullSubject = `${subjectColumns}, list_digest`;

export async function installCommandSchema(client: postgres.Sql, owner: string) {
  return client.begin(async db => {
    await db.unsafe(`
    create schema b2a;
    revoke all on schema b2a from public;
    create unique index b2a_source_row_tuple on public.membership_import_rows
      (tenant_id,legal_entity_id,list_id,origin,id,member_user_id,member_verified_at,evidence_class,evidence_ref,source_paid_through);
    create table b2a.principals (login name primary key, actor_id text not null, tenant_id text not null,
      role_name text not null, session_token text not null, expires_at timestamptz not null,login_oid oid not null default 0);
    create function b2a.stamp_login_identity() returns trigger language plpgsql security invoker set search_path=pg_catalog as $$
      begin select oid into new.login_oid from pg_roles where rolname=new.login;
        if new.login_oid is null then raise check_violation using message='B2a login role unavailable';end if;return new;end $$;
    revoke all on function b2a.stamp_login_identity() from public;
    create trigger b2a_stamp_login before insert on b2a.principals for each row execute function b2a.stamp_login_identity();
    create table b2a.finance_designations (id text primary key, actor_id text not null, tenant_id text not null,
      legal_entity_id text not null, target_kind text not null, target_id text not null,
      issuer_id text not null check (issuer_id <> actor_id), valid_from timestamptz not null,
      valid_until timestamptz not null, revoked boolean not null default false,
      revision integer not null default 1 check (revision>0), unique (id,revision),unique(id,revision,actor_id),
      check (isfinite(valid_from) and isfinite(valid_until) and valid_from < valid_until));
    create table b2a.sources (${subjectDefinition}, handle text primary key,
      object_version text not null check (object_version<>''), content_digest text not null check (content_digest ~ '^[a-f0-9]{64}$'), recorder_id text not null check (recorder_id<>''),
      recorder_authority text not null check (recorder_authority<>''), recorded_at timestamptz not null check (isfinite(recorded_at)),
      target_kind text not null, target_id text not null,
      state text not null default 'available' check (state in ('available','inaccessible','replaced','revoked')), ${rootFk}, ${rowFk});
    create table b2a.finance_versions (${subjectDefinition},
      finance_verification_id text not null, revision integer not null, predecessor integer,
      object_version text not null, content_digest text not null, source_handle text not null references b2a.sources(handle),
      recorder_id text not null, recorder_authority text not null, verifier_id text not null,
      designation_id text not null, designation_revision integer not null, source_recorded_at timestamptz not null check(isfinite(source_recorded_at)), occurred_at timestamptz not null,
      revoker_id text, revoker_designation_id text,revoker_designation_revision integer, reason text,
      foreign key (designation_id,designation_revision,verifier_id) references b2a.finance_designations(id,revision,actor_id),
      foreign key (revoker_designation_id,revoker_designation_revision,revoker_id) references b2a.finance_designations(id,revision,actor_id), primary key (tenant_id,legal_entity_id,list_id,import_row_id,revision),
      unique (${fullSubject},finance_verification_id,revision,source_handle,object_version,content_digest,recorder_id,recorder_authority,source_recorded_at),
      unique (${fullSubject},finance_verification_id,revision),
      ${rootFk}, ${rowFk},
      foreign key (${fullSubject},finance_verification_id,predecessor,source_handle,object_version,content_digest,recorder_id,recorder_authority,source_recorded_at)
        references b2a.finance_versions (${fullSubject},finance_verification_id,revision,source_handle,object_version,content_digest,recorder_id,recorder_authority,source_recorded_at),
      check (isfinite(occurred_at)),
      check ((revision=1 and predecessor is null and reason is null and revoker_id is null and revoker_designation_id is null and revoker_designation_revision is null) or
        (revision=2 and predecessor is not null and predecessor=1 and reason='proof_withdrawn' and revoker_id is not null and revoker_designation_id is not null and revoker_designation_revision is not null)));
    create table b2a.row_versions (${subjectDefinition}, finance_verification_id text not null,
      finance_revision integer not null check (finance_revision=1), list_revision integer not null check (list_revision=1),
      row_revision integer not null, predecessor integer, occurred_at timestamptz not null, reason text,
      agreement_version_id text not null default 'individual' check ((origin='prior_paid_individual' and agreement_version_id='individual') or (origin='prior_paid_company' and agreement_version_id<>'' and agreement_version_id<>'individual')),
      primary key (tenant_id,legal_entity_id,list_id,import_row_id,row_revision),
      unique (${fullSubject},finance_verification_id,finance_revision,list_revision,agreement_version_id,row_revision),
      ${rootFk}, ${rowFk},
      foreign key (${fullSubject},finance_verification_id,finance_revision)
        references b2a.finance_versions (${fullSubject},finance_verification_id,revision),
      foreign key (tenant_id,legal_entity_id,list_id,origin,list_digest,list_revision)
        references public.membership_prior_paid_list_revisions(tenant_id,legal_entity_id,list_id,origin,digest,revision),
      foreign key (${fullSubject},finance_verification_id,finance_revision,list_revision,agreement_version_id,predecessor)
        references b2a.row_versions (${fullSubject},finance_verification_id,finance_revision,list_revision,agreement_version_id,row_revision),
      check (isfinite(occurred_at)),
      check ((row_revision=1 and predecessor is null and reason is null) or
        (row_revision=2 and predecessor is not null and predecessor=1 and reason in ('proof_withdrawn','member_binding_invalid'))));
    create table b2a.receipts (actor_id text not null, command text not null, key text not null,
      payload_digest text not null, result jsonb not null, tenant_id text not null, primary key (tenant_id,actor_id,command,key));
    create table b2a.lock_leases (backend_pid integer not null,transaction_id bigint not null,login name not null,
      authority_keys bigint[] not null,root_keys bigint[] not null,period_keys bigint[] not null,shared_roots boolean not null,primary key (backend_pid,transaction_id,login));
    create table b2a.failure_census (sqlstate text not null, constraint_name text not null, command text not null);
    create table b2a.audit (command_id text primary key, command text not null,
      actor_id text not null, target_id text not null, outcome text not null, reason_code text);
  `);
    await installJournalGuards(db);
    const tables = [
      'principals',
      'finance_designations',
      'sources',
      'finance_versions',
      'row_versions',
      'receipts',
      'audit',
      'failure_census',
      'lock_leases',
    ];
    for (const table of tables) {
      await db.unsafe(`alter table b2a.${table} enable row level security;
      alter table b2a.${table} force row level security;
      create policy b2a_command_only on b2a.${table} to ${quoteIdentifier(owner)} using (true) with check (true);
      revoke all on b2a.${table} from public`);
    }
    await db`grant usage on schema b2a, public to ${db(owner)}`;
    for (const table of ['principals', 'finance_designations', 'sources']) {
      const columns = await db<{ attname: string }[]>`select attname from pg_attribute where
      attrelid = ${'b2a.' + table}::regclass and attnum>0 and not attisdropped order by attnum`;
      await db.unsafe(
        `grant select (${columns.map(row => quoteIdentifier(row.attname)).join(',')}) on b2a.${table} to ${quoteIdentifier(owner)}`
      );
    }
    for (const table of [
      'finance_versions',
      'row_versions',
      'receipts',
      'audit',
      'failure_census',
      'lock_leases',
    ]) {
      const columns = await db<{ attname: string }[]>`select attname from pg_attribute where
      attrelid = ${'b2a.' + table}::regclass and attnum>0 and not attisdropped order by attnum`;
      await db.unsafe(`grant select (${columns.map(row => quoteIdentifier(row.attname)).join(',')}),
      insert (${columns.map(row => quoteIdentifier(row.attname)).join(',')}) on b2a.${table} to ${quoteIdentifier(owner)}`);
    }
  });
}
