import type postgres from 'postgres';
import { referenceExcludedPattern } from './reference.test-support';
import { CLAIM_STATUS_LIFECYCLE_STATE_MAP } from '../../lifecycle-state';
import { quoteIdentifier, quoteSqlLiteral } from '../../../../../database/test/rls-test-connection';

export async function installJuristSchema(db: postgres.Sql, projector: string, reader: string) {
  const projectRole = quoteIdentifier(projector);
  const readRole = quoteIdentifier(reader);
  const phase = Object.entries(CLAIM_STATUS_LIFECYCLE_STATE_MAP)
    .map(
      ([status, state]) =>
        `when case_lifecycle_state = ${quoteSqlLiteral(state.caseLifecycleState)} and
      recovery_lifecycle_state = ${quoteSqlLiteral(state.recoveryLifecycleState)} then ${quoteSqlLiteral(status)}`
    )
    .join('\n');
  await db.unsafe(`
    create table d1_principals (login_oid oid primary key, tenant_id text not null,
      principal_id text not null, branch_id text not null, role text not null, active boolean not null);
    create table d1_cases (id text not null, tenant_id text not null, access_tenant_id text,
      reference text, case_lifecycle_state text not null, recovery_lifecycle_state text not null,
      status_updated_at timestamptz, private_note text not null, branch_id text not null,
      primary key (tenant_id,id), unique (tenant_id,reference));
    create table d1_assignments (id text primary key, tenant_id text not null,
      claim_id text not null, principal_id text not null, state text not null,
      revoked_at timestamptz, foreign key (tenant_id,claim_id) references d1_cases(tenant_id,id));
    create table d1_correspondence (sequence integer primary key, tenant_id text not null,
      claim_id text not null, direction text not null check(direction in ('inbound','outbound')),
      channel text not null check(channel in ('email','post','phone','portal','other')),
      party_kind text not null check(party_kind in ('insurer','bureau','other')),
      occurred_at timestamptz not null, body text not null, party_contact text not null,
      document_url text not null, foreign key (tenant_id,claim_id) references d1_cases(tenant_id,id));
    create table d1_audit (event text primary key);
    insert into d1_audit values ('synthetic-audit-before-read');
    alter table d1_principals enable row level security;
    alter table d1_principals force row level security;
    alter table d1_cases enable row level security;
    alter table d1_cases force row level security;
    alter table d1_assignments enable row level security;
    alter table d1_assignments force row level security;
    alter table d1_correspondence enable row level security;
    alter table d1_correspondence force row level security;
    create policy d1_principal_self on d1_principals for select to ${projectRole} using (
      login_oid = session_user::regrole::oid and active and role = 'legal'
      and tenant_id = current_setting('app.current_tenant_id',true)
      and tenant_id = current_setting('app.current_access_tenant_id',true)
      and principal_id = current_setting('app.current_actor_id',true));
    create policy d1_assignment_scope on d1_assignments for select to ${projectRole} using (
      exists (select 1 from d1_principals p where p.tenant_id = d1_assignments.tenant_id
        and p.principal_id = d1_assignments.principal_id));
    create policy d1_case_scope on d1_cases for select to ${projectRole} using (
      tenant_id = coalesce(access_tenant_id,tenant_id)
      and exists (select 1 from d1_principals p where p.tenant_id = d1_cases.tenant_id)
      and (select count(*) from d1_assignments a where a.tenant_id = d1_cases.tenant_id
        and a.claim_id = d1_cases.id and a.state = 'active' and a.revoked_at is null) = 1);
    create policy d1_correspondence_scope on d1_correspondence for select to ${projectRole} using (
      exists (select 1 from d1_cases c where c.tenant_id = d1_correspondence.tenant_id
        and c.id = d1_correspondence.claim_id));
    grant usage on schema public to ${projectRole}, ${readRole};
    grant select (login_oid,tenant_id,principal_id,role,active) on d1_principals to ${projectRole};
    grant select (id,tenant_id,access_tenant_id,reference,case_lifecycle_state,recovery_lifecycle_state,
      status_updated_at) on d1_cases to ${projectRole};
    grant select (id,tenant_id,claim_id,principal_id,state,revoked_at) on d1_assignments to ${projectRole};
    grant select (sequence,tenant_id,claim_id,direction,channel,party_kind,occurred_at)
      on d1_correspondence to ${projectRole};
    create view d1_case_projection with (security_barrier=true) as
      select reference, phase, status_updated_at from (
        select reference, case ${phase} else null end as phase, status_updated_at from d1_cases
      ) c where char_length(reference) between 1 and 128
        and reference collate "C" !~ ${quoteSqlLiteral(referenceExcludedPattern)}
        and phase is not null and phase <> 'draft';
    create view d1_correspondence_projection with (security_barrier=true) as
      select c.reference, coalesce((select jsonb_agg(jsonb_build_object(
        'direction', w.direction, 'channel', w.channel, 'partyKind', w.party_kind,
        'occurredAt', to_char(w.occurred_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))
        order by w.occurred_at,w.sequence) from (
          select direction,channel,party_kind,occurred_at,sequence from d1_correspondence
          where tenant_id = c.tenant_id and claim_id = c.id
          order by occurred_at,sequence limit 101
        ) w), '[]'::jsonb) as correspondence
      from d1_cases c join d1_case_projection allowed on allowed.reference = c.reference;
    grant create on schema public to ${projectRole};
    alter view d1_case_projection owner to ${projectRole};
    alter view d1_correspondence_projection owner to ${projectRole};
    revoke create on schema public from ${projectRole};
    grant select on d1_case_projection, d1_correspondence_projection to ${readRole};
  `);
}
