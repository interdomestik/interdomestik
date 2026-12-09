import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { user } from './auth';

import { branches } from './rbac';
import { tenants } from './tenants';

export const officeAgentContactRequests = pgTable(
  'office_agent_contact_requests',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    memberId: text('member_id').notNull(),
    agentId: text('agent_id').notNull(),
    attributionId: text('attribution_id').notNull(),
    officeBranchId: text('office_branch_id').notNull(),
    requestedByUserId: text('requested_by_user_id').notNull(),
    createKey: text('create_key').notNull(),
    agentNoticeId: text('agent_notice_id').notNull(),
    officeNoticeId: text('office_notice_id').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    outcome: text('outcome'),
    outcomeNote: text('outcome_note'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  table => [
    foreignKey({
      name: 'office_agent_contact_member_fk',
      columns: [table.tenantId, table.memberId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'office_agent_contact_agent_fk',
      columns: [table.tenantId, table.agentId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'office_agent_contact_requester_fk',
      columns: [table.tenantId, table.requestedByUserId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'office_agent_contact_branch_fk',
      columns: [table.tenantId, table.officeBranchId],
      foreignColumns: [branches.tenantId, branches.id],
    }),
    unique('office_agent_contact_create_uq').on(
      table.tenantId,
      table.requestedByUserId,
      table.createKey
    ),
    unique('office_agent_contact_agent_notice_uq').on(table.agentNoticeId),
    unique('office_agent_contact_office_notice_uq').on(table.officeNoticeId),
    check('office_agent_contact_notice_ck', sql`${table.agentNoticeId} <> ${table.officeNoticeId}`),
    check('office_agent_contact_time_ck', sql`pg_catalog.isfinite(${table.createdAt})`),
    check(
      'office_agent_contact_outcome_ck',
      sql`(
        ${table.outcome} is null and ${table.outcomeNote} is null and ${table.completedAt} is null
      ) or (
        ${table.outcome} is not null and ${table.outcome} in ('contacted', 'not_found')
        and ${table.outcomeNote} is not null and pg_catalog.char_length(${table.outcomeNote}) between 1 and 240
        and ${table.outcomeNote} !~ '^[[:space:]]|[[:space:]]$'
        and ${table.completedAt} is not null and pg_catalog.isfinite(${table.completedAt})
      )`
    ),
    index('office_agent_contact_office_idx').on(
      table.tenantId,
      table.memberId,
      table.officeBranchId,
      table.createdAt,
      table.id
    ),
    pgPolicy('office_agent_contact_select', {
      for: 'select',
      using: sql`"office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "office_agent_contact_requests"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '') and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    ) and case nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        when 'agent' then ("office_agent_contact_requests"."agent_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '') and exists (
    select 1
    from public.agent_clients link
    join public."user" member on member.tenant_id = link.tenant_id and member.id = link.member_id
    join public."user" agent on agent.tenant_id = link.tenant_id and agent.id = link.agent_id
    where link.tenant_id = "office_agent_contact_requests"."tenant_id" and link.id = "office_agent_contact_requests"."attribution_id"
      and link.member_id = "office_agent_contact_requests"."member_id" and link.agent_id = "office_agent_contact_requests"."agent_id"
      and link.status = 'active' and member.role = 'member' and agent.role = 'agent'
      and not exists (
        select 1 from public.agent_clients other
        where other.tenant_id = link.tenant_id and other.member_id = link.member_id
          and other.id <> link.id and other.status = 'active'
      )
  ))
        when 'staff' then ("office_agent_contact_requests"."office_branch_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    and exists (
      select 1 from public.branches office
      where office.tenant_id = "office_agent_contact_requests"."tenant_id" and office.id = "office_agent_contact_requests"."office_branch_id"
        and office.is_active
    )
    and exists (
      select 1 from public.claim c
      where c.tenant_id = "office_agent_contact_requests"."tenant_id"
        and coalesce(c.access_tenant_id, c.tenant_id) = "office_agent_contact_requests"."tenant_id"
        and c.branch_id = "office_agent_contact_requests"."office_branch_id" and c."userId" = "office_agent_contact_requests"."member_id"
        and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'branch_manager' or c."staffId" = nullif(pg_catalog.current_setting('app.current_actor_id', true), ''))
        and (
          (c.case_lifecycle_state in ('submitted', 'verification', 'evaluation') and c.recovery_lifecycle_state = 'not_started')
          or (c.case_lifecycle_state = 'recovery' and c.recovery_lifecycle_state in ('submitted_to_airline', 'negotiation', 'court'))
          or (c.case_lifecycle_state = 'resolved' and c.recovery_lifecycle_state = 'resolved')
          or (c.case_lifecycle_state = 'rejected' and c.recovery_lifecycle_state = 'closed')
        )
    ))
        when 'branch_manager' then ("office_agent_contact_requests"."office_branch_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    and exists (
      select 1 from public.branches office
      where office.tenant_id = "office_agent_contact_requests"."tenant_id" and office.id = "office_agent_contact_requests"."office_branch_id"
        and office.is_active
    )
    and exists (
      select 1 from public.claim c
      where c.tenant_id = "office_agent_contact_requests"."tenant_id"
        and coalesce(c.access_tenant_id, c.tenant_id) = "office_agent_contact_requests"."tenant_id"
        and c.branch_id = "office_agent_contact_requests"."office_branch_id" and c."userId" = "office_agent_contact_requests"."member_id"
        and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'branch_manager' or c."staffId" = nullif(pg_catalog.current_setting('app.current_actor_id', true), ''))
        and (
          (c.case_lifecycle_state in ('submitted', 'verification', 'evaluation') and c.recovery_lifecycle_state = 'not_started')
          or (c.case_lifecycle_state = 'recovery' and c.recovery_lifecycle_state in ('submitted_to_airline', 'negotiation', 'court'))
          or (c.case_lifecycle_state = 'resolved' and c.recovery_lifecycle_state = 'resolved')
          or (c.case_lifecycle_state = 'rejected' and c.recovery_lifecycle_state = 'closed')
        )
    ))
        else false end`,
    }),
    pgPolicy('office_agent_contact_insert', {
      for: 'insert',
      withCheck: sql`"office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "office_agent_contact_requests"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '') and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    ) and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('staff', 'branch_manager') and "office_agent_contact_requests"."office_branch_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    and exists (
      select 1 from public.branches office
      where office.tenant_id = "office_agent_contact_requests"."tenant_id" and office.id = "office_agent_contact_requests"."office_branch_id"
        and office.is_active
    )
    and exists (
      select 1 from public.claim c
      where c.tenant_id = "office_agent_contact_requests"."tenant_id"
        and coalesce(c.access_tenant_id, c.tenant_id) = "office_agent_contact_requests"."tenant_id"
        and c.branch_id = "office_agent_contact_requests"."office_branch_id" and c."userId" = "office_agent_contact_requests"."member_id"
        and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'branch_manager' or c."staffId" = nullif(pg_catalog.current_setting('app.current_actor_id', true), ''))
        and (
          (c.case_lifecycle_state in ('submitted', 'verification', 'evaluation') and c.recovery_lifecycle_state = 'not_started')
          or (c.case_lifecycle_state = 'recovery' and c.recovery_lifecycle_state in ('submitted_to_airline', 'negotiation', 'court'))
          or (c.case_lifecycle_state = 'resolved' and c.recovery_lifecycle_state = 'resolved')
          or (c.case_lifecycle_state = 'rejected' and c.recovery_lifecycle_state = 'closed')
        )
    )
        and "office_agent_contact_requests"."requested_by_user_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '') and "office_agent_contact_requests"."outcome" is null and exists (
    select 1
    from public.agent_clients link
    join public."user" member on member.tenant_id = link.tenant_id and member.id = link.member_id
    join public."user" agent on agent.tenant_id = link.tenant_id and agent.id = link.agent_id
    where link.tenant_id = "office_agent_contact_requests"."tenant_id" and link.id = "office_agent_contact_requests"."attribution_id"
      and link.member_id = "office_agent_contact_requests"."member_id" and link.agent_id = "office_agent_contact_requests"."agent_id"
      and link.status = 'active' and member.role = 'member' and agent.role = 'agent'
      and not exists (
        select 1 from public.agent_clients other
        where other.tenant_id = link.tenant_id and other.member_id = link.member_id
          and other.id <> link.id and other.status = 'active'
      )
  )`,
    }),
    pgPolicy('office_agent_contact_update', {
      for: 'update',
      using: sql`"office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "office_agent_contact_requests"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '') and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    ) and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'agent' and "office_agent_contact_requests"."agent_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '') and exists (
    select 1
    from public.agent_clients link
    join public."user" member on member.tenant_id = link.tenant_id and member.id = link.member_id
    join public."user" agent on agent.tenant_id = link.tenant_id and agent.id = link.agent_id
    where link.tenant_id = "office_agent_contact_requests"."tenant_id" and link.id = "office_agent_contact_requests"."attribution_id"
      and link.member_id = "office_agent_contact_requests"."member_id" and link.agent_id = "office_agent_contact_requests"."agent_id"
      and link.status = 'active' and member.role = 'member' and agent.role = 'agent'
      and not exists (
        select 1 from public.agent_clients other
        where other.tenant_id = link.tenant_id and other.member_id = link.member_id
          and other.id <> link.id and other.status = 'active'
      )
  ) and "office_agent_contact_requests"."outcome" is null`,
      withCheck: sql`"office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "office_agent_contact_requests"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "office_agent_contact_requests"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '') and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    ) and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'agent' and "office_agent_contact_requests"."agent_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '') and exists (
    select 1
    from public.agent_clients link
    join public."user" member on member.tenant_id = link.tenant_id and member.id = link.member_id
    join public."user" agent on agent.tenant_id = link.tenant_id and agent.id = link.agent_id
    where link.tenant_id = "office_agent_contact_requests"."tenant_id" and link.id = "office_agent_contact_requests"."attribution_id"
      and link.member_id = "office_agent_contact_requests"."member_id" and link.agent_id = "office_agent_contact_requests"."agent_id"
      and link.status = 'active' and member.role = 'member' and agent.role = 'agent'
      and not exists (
        select 1 from public.agent_clients other
        where other.tenant_id = link.tenant_id and other.member_id = link.member_id
          and other.id <> link.id and other.status = 'active'
      )
  ) and "office_agent_contact_requests"."outcome" is not null`,
    }),
  ]
).enableRLS();
