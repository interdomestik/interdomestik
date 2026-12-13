import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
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
import { membershipSales } from './membership-sales';
import { membershipBankAccounts } from './membership-bank-accounts';
import { branches } from './rbac';

export const membershipPayments = pgTable(
  'membership_payments',
  {
    id: uuid('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    saleId: text('sale_id').notNull(),
    channel: text('channel', { enum: ['cash', 'bank_transfer'] }).notNull(),
    amount: bigint('amount_mkd_minor', { mode: 'bigint' }).notNull(),
    issuerId: text('issuer_id').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    documentType: text('document_type').notNull(),
    documentVersion: integer('document_version').notNull(),
    series: text('document_series').notNull(),
    number: text('document_number').notNull(),
    officeId: text('office_id'),
    fiscalSeries: text('fiscal_series'),
    fiscalNumber: text('fiscal_number'),
    transferReference: text('transfer_reference'),
    receivingAccountRef: text('receiving_account_ref'),
  },
  table => [
    unique('membership_payments_sale_uq').on(table.tenantId, table.saleId),
    unique('membership_payments_fact_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.id,
      table.channel,
      table.amount,
      table.issuerId
    ),
    unique('membership_payments_cash_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.id,
      table.officeId,
      table.issuerId
    ),
    unique('membership_payments_invoice_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.id,
      table.transferReference
    ),
    unique('membership_payments_number_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.series,
      table.number
    ),
    unique('membership_payments_fiscal_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.officeId,
      table.fiscalSeries,
      table.fiscalNumber
    ),
    unique('membership_payments_transfer_reference_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.transferReference
    ),
    foreignKey({
      name: 'membership_payments_sale_fk',
      columns: [table.tenantId, table.legalEntityId, table.saleId, table.channel, table.amount],
      foreignColumns: [
        membershipSales.tenantId,
        membershipSales.legalEntityId,
        membershipSales.id,
        membershipSales.channel,
        membershipSales.amountMkdMinor,
      ],
    }),
    foreignKey({
      name: 'membership_payments_issuer_fk',
      columns: [table.tenantId, table.issuerId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'membership_payments_office_fk',
      columns: [table.tenantId, table.officeId],
      foreignColumns: [branches.tenantId, branches.id],
    }),
    unique('membership_payments_bank_account_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.id,
      table.receivingAccountRef
    ),
    foreignKey({
      name: 'membership_payments_bank_account_fk',
      columns: [table.tenantId, table.legalEntityId, table.receivingAccountRef],
      foreignColumns: [
        membershipBankAccounts.tenantId,
        membershipBankAccounts.legalEntityId,
        membershipBankAccounts.accountRef,
      ],
    }),
    check(
      'membership_payments_bank_account_ck',
      sql`(${table.channel} = 'bank_transfer') = (${table.receivingAccountRef} is not null)`
    ),
    check(
      'membership_payments_document_ck',
      sql`
      isfinite(${table.issuedAt}) and ${table.documentVersion} > 0
      and ${table.documentType} ~ '^[a-z][a-z0-9_]{0,63}$'
      and ${table.series} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and ${table.number} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
    `
    ),
    check(
      'membership_payments_channel_ck',
      sql`
      (${table.channel} = 'cash' and ${table.officeId} is not null
        and ${table.fiscalSeries} is not null and ${table.fiscalSeries} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and ${table.fiscalNumber} is not null and ${table.fiscalNumber} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and ${table.transferReference} is null)
      or
      (${table.channel} = 'bank_transfer' and ${table.officeId} is null
        and ${table.fiscalSeries} is null and ${table.fiscalNumber} is null
        and ${table.transferReference} is not null and ${table.transferReference} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$')
    `
    ),
    pgPolicy('membership_payments_select', {
      for: 'select',
      using: sql`"membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payments"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payments"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and (("membership_payments"."channel" = 'bank_transfer' and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')) or ("membership_payments"."channel" = 'cash' and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_payments"."tenant_id"
        and office.id = "membership_payments"."office_id" and office.is_active
    ) and ((nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')) or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')
      and ("membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') or (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'admin' and nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '') is null))))))`,
    }),
    pgPolicy('membership_payments_insert', {
      for: 'insert',
      withCheck: sql`"membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payments"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payments"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payments"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and (("membership_payments"."channel" = 'cash' and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_payments"."issuer_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_payments"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')) and exists (
      select 1 from public.branches office
      where office.tenant_id = "membership_payments"."tenant_id"
        and office.id = "membership_payments"."office_id" and office.is_active
      for share of office
    )) or ("membership_payments"."channel" = 'bank_transfer' and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin')))
    and exists (
      select 1 from public.membership_sales parent
      where parent.tenant_id = "membership_payments"."tenant_id"
        and parent.legal_entity_id = "membership_payments"."legal_entity_id"
        and parent.id = "membership_payments"."sale_id"
        and parent.voided_at is null and parent.kind = 'individual' and ("membership_payments"."channel" = 'bank_transfer' or (parent.sold_by = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
          and parent.branch_id = "membership_payments"."office_id"))
      for share of parent
    )
    and ("membership_payments"."channel" = 'cash' or exists (
      select 1 from public.membership_bank_accounts account
      where account.tenant_id = "membership_payments"."tenant_id"
        and account.legal_entity_id = "membership_payments"."legal_entity_id"
        and account.account_ref = "membership_payments"."receiving_account_ref" and account.active
    ))
    and exists (
      select 1 from public.tenant_settings gate
      where gate.tenant_id = "membership_payments"."tenant_id"
        and gate.category = 'pilot' and gate.key = 'new_sales'
        and gate.value->'enabled' = 'true'::jsonb
        and jsonb_typeof(gate.value->'revision') = 'number'
        and gate.value - 'enabled' - 'revision' = '{}'::jsonb
        and case when (gate.value->>'revision') ~ '^[1-9][0-9]{0,15}$'
          then (gate.value->>'revision')::numeric <= 9007199254740991
          else false end
      for share of gate
    )`,
    }),
  ]
).enableRLS();
