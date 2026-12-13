import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  foreignKey,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { branches } from './rbac';
import { legalEntities } from './tenant-entity-decomposition';

export const membershipPaymentReconciliations = pgTable(
  'membership_payment_reconciliations',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    recordedBy: text('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    evidenceRef: text('evidence_ref').notNull(),
  },
  table => [
    unique('membership_payment_reconciliations_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.paymentId
    ),
    foreignKey({
      name: 'membership_payment_reconciliations_actor_fk',
      columns: [table.tenantId, table.recordedBy],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_payment_reconciliations_facts_ck',
      sql`
      isfinite(${table.recordedAt}) and ${table.evidenceRef} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
    `
    ),
    pgPolicy('membership_payment_reconciliations_select', {
      for: 'select',
      using: sql`"membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_reconciliations"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_reconciliations"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and parent.id = "membership_payment_reconciliations"."payment_id"
    )`,
    }),
    pgPolicy('membership_payment_reconciliations_insert', {
      for: 'insert',
      withCheck: sql`"membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_reconciliations"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_reconciliations"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_reconciliations"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin') and "membership_payment_reconciliations"."recorded_by" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and exists (
          select 1 from public.branches office
          where office.tenant_id = parent.tenant_id
            and office.id = parent.office_id and office.is_active
          for share of office
        )
        and parent.id = "membership_payment_reconciliations"."payment_id"
    )
    and exists (
      select 1 from public.membership_payment_settlements parent
      where parent.tenant_id = "membership_payment_reconciliations"."tenant_id"
        and parent.legal_entity_id = "membership_payment_reconciliations"."legal_entity_id"
        and parent.payment_id = "membership_payment_reconciliations"."payment_id"
        and parent.channel = 'cash'
        and parent.verified_at <= "membership_payment_reconciliations"."recorded_at"
    )`,
    }),
  ]
).enableRLS();

export const membershipOfficeCashCloses = pgTable(
  'membership_office_cash_closes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    officeId: text('office_id').notNull(),
    businessDate: date('business_date').notNull(),
    closedBy: text('closed_by').notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true }).notNull(),
    policyVersion: integer('policy_version').default(1).notNull(),
    openingAmount: bigint('opening_amount_mkd_minor', { mode: 'bigint' }).notNull(),
    collectedAmount: bigint('collected_amount_mkd_minor', { mode: 'bigint' }).notNull(),
    depositedAmount: bigint('deposited_amount_mkd_minor', { mode: 'bigint' }).notNull(),
    endingAmount: bigint('ending_amount_mkd_minor', { mode: 'bigint' }).notNull(),
  },
  table => [
    unique('membership_office_cash_closes_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.officeId,
      table.businessDate
    ),
    unique('membership_office_cash_closes_office_day_uq').on(
      table.tenantId,
      table.officeId,
      table.businessDate
    ),
    foreignKey({
      name: 'membership_office_cash_closes_entity_fk',
      columns: [table.tenantId, table.legalEntityId],
      foreignColumns: [legalEntities.tenantId, legalEntities.id],
    }),
    foreignKey({
      name: 'membership_office_cash_closes_office_fk',
      columns: [table.tenantId, table.officeId],
      foreignColumns: [branches.tenantId, branches.id],
    }),
    foreignKey({
      name: 'membership_office_cash_closes_actor_fk',
      columns: [table.tenantId, table.closedBy],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_office_cash_closes_facts_ck',
      sql`
      isfinite(${table.closedAt}) and isfinite(${table.businessDate})
      and ${table.openingAmount} >= 0 and ${table.collectedAmount} >= 0
      and ${table.depositedAmount} >= 0 and ${table.endingAmount} >= 0
      and ${table.endingAmount}::numeric = ${table.openingAmount}::numeric + ${table.collectedAmount} - ${table.depositedAmount}
    `
    ),
    pgPolicy('membership_office_cash_closes_select', {
      for: 'select',
      using: sql`"membership_office_cash_closes"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_office_cash_closes"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_office_cash_closes"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_office_cash_closes"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')
      and ("membership_office_cash_closes"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'admin' and nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') is null))) and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_office_cash_closes"."tenant_id"
        and office.id = "membership_office_cash_closes"."office_id" and office.is_active
    )`,
    }),
    pgPolicy('membership_office_cash_closes_insert', {
      for: 'insert',
      withCheck: sql`false`,
    }),
  ]
).enableRLS();

// Retain every outstanding item's state as recorded at close, even after it is reconciled.
export const membershipOfficeCashCloseItems = pgTable(
  'membership_office_cash_close_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    officeId: text('office_id').notNull(),
    businessDate: date('business_date').notNull(),
    paymentId: uuid('payment_id').notNull(),
    collectorId: text('collector_id').notNull(),
    state: text('state', { enum: ['collected', 'handed_in', 'verified'] }).notNull(),
  },
  table => [
    unique('membership_office_cash_close_items_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.officeId,
      table.businessDate,
      table.paymentId
    ),
    foreignKey({
      name: 'membership_office_cash_close_items_close_fk',
      columns: [table.tenantId, table.legalEntityId, table.officeId, table.businessDate],
      foreignColumns: [
        membershipOfficeCashCloses.tenantId,
        membershipOfficeCashCloses.legalEntityId,
        membershipOfficeCashCloses.officeId,
        membershipOfficeCashCloses.businessDate,
      ],
    }),
    check(
      'membership_office_cash_close_items_state_ck',
      sql`${table.state} in ('collected', 'handed_in', 'verified')`
    ),
    pgPolicy('membership_office_cash_close_items_select', {
      for: 'select',
      using: sql`"membership_office_cash_close_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_office_cash_close_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_office_cash_close_items"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_office_cash_close_items"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_office_cash_closes parent
      where parent.tenant_id = "membership_office_cash_close_items"."tenant_id"
        and parent.legal_entity_id = "membership_office_cash_close_items"."legal_entity_id"
        and parent.office_id = "membership_office_cash_close_items"."office_id"
        and parent.business_date = "membership_office_cash_close_items"."business_date"
    )`,
    }),
    pgPolicy('membership_office_cash_close_items_insert', {
      for: 'insert',
      withCheck: sql`false`,
    }),
  ]
).enableRLS();
