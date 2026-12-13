import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { membershipBankStatementItems } from './membership-bank-statement-items';
import { membershipPayments } from './membership-payments';

export const membershipCashHandIns = pgTable(
  'membership_cash_hand_ins',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    officeId: text('office_id').notNull(),
    collectorId: text('collector_id').notNull(),
    receiverId: text('receiver_id').notNull(),
    handedInAt: timestamp('handed_in_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
  },
  table => [
    unique('membership_cash_hand_ins_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.paymentId
    ),
    foreignKey({
      name: 'membership_cash_hand_ins_receiver_fk',
      columns: [table.tenantId, table.receiverId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_cash_hand_ins_facts_ck',
      sql`isfinite(${table.handedInAt}) and ${table.collectorId} <> ${table.receiverId}`
    ),
    pgPolicy('membership_cash_hand_ins_select', {
      for: 'select',
      using: sql`"membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_cash_hand_ins"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_cash_hand_ins"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_cash_hand_ins"."tenant_id"
        and parent.legal_entity_id = "membership_cash_hand_ins"."legal_entity_id"
        and parent.id = "membership_cash_hand_ins"."payment_id"
    )`,
    }),
    pgPolicy('membership_cash_hand_ins_insert', {
      for: 'insert',
      withCheck: sql`"membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_cash_hand_ins"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_cash_hand_ins"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_cash_hand_ins"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and (nullif(pg_catalog.current_setting('app.current_actor_role', true), '') = 'staff' and "membership_cash_hand_ins"."collector_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and "membership_cash_hand_ins"."office_id" = nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), ''))
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_cash_hand_ins"."tenant_id"
        and parent.legal_entity_id = "membership_cash_hand_ins"."legal_entity_id"
        and parent.id = "membership_cash_hand_ins"."payment_id"
        and parent.issued_at <= "membership_cash_hand_ins"."handed_in_at"
    )
    and exists (
          select 1 from public.branches office
          where office.tenant_id = "membership_cash_hand_ins".tenant_id
            and office.id = "membership_cash_hand_ins".office_id and office.is_active
          for share of office
        )
    and exists (
      select 1 from public."user" lead
      where lead.tenant_id = "membership_cash_hand_ins"."tenant_id" and lead.id = "membership_cash_hand_ins"."receiver_id"
        and lead.role = 'tenant_admin' and lead.branch_id = "membership_cash_hand_ins"."office_id"
      for share of lead
    )`,
    }),
  ]
).enableRLS();

export const membershipPaymentSettlements = pgTable(
  'membership_payment_settlements',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    paymentId: uuid('payment_id').notNull(),
    channel: text('channel', { enum: ['cash', 'bank_transfer'] }).notNull(),
    amount: bigint('amount_mkd_minor', { mode: 'bigint' }).notNull(),
    issuerId: text('issuer_id').notNull(),
    verifierId: text('verifier_id').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    cashHandInPaymentId: uuid('cash_hand_in_payment_id'),
    statementAccountRef: text('statement_account_ref'),
    statementItemRef: text('statement_item_ref'),
    transferReference: text('transfer_reference'),
  },
  table => [
    unique('membership_payment_settlements_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.paymentId
    ),
    unique('membership_payment_settlements_statement_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.statementAccountRef,
      table.statementItemRef
    ),
    foreignKey({
      name: 'membership_payment_settlements_cash_fk',
      columns: [table.tenantId, table.legalEntityId, table.cashHandInPaymentId],
      foreignColumns: [
        membershipCashHandIns.tenantId,
        membershipCashHandIns.legalEntityId,
        membershipCashHandIns.paymentId,
      ],
    }),
    foreignKey({
      name: 'membership_payment_settlements_verifier_fk',
      columns: [table.tenantId, table.verifierId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'membership_payment_settlements_bank_account_fk',
      columns: [table.tenantId, table.legalEntityId, table.paymentId, table.statementAccountRef],
      foreignColumns: [
        membershipPayments.tenantId,
        membershipPayments.legalEntityId,
        membershipPayments.id,
        membershipPayments.receivingAccountRef,
      ],
    }),
    foreignKey({
      name: 'membership_payment_settlements_bank_item_fk',
      columns: [
        table.tenantId,
        table.legalEntityId,
        table.statementAccountRef,
        table.statementItemRef,
        table.transferReference,
        table.amount,
      ],
      foreignColumns: [
        membershipBankStatementItems.tenantId,
        membershipBankStatementItems.legalEntityId,
        membershipBankStatementItems.accountRef,
        membershipBankStatementItems.bankTransactionId,
        membershipBankStatementItems.transferReference,
        membershipBankStatementItems.amount,
      ],
    }),
    check(
      'membership_payment_settlements_actor_ck',
      sql`isfinite(${table.verifiedAt}) and ${table.issuerId} <> ${table.verifierId}`
    ),
    check(
      'membership_payment_settlements_channel_ck',
      sql`
      (${table.channel} = 'cash' and ${table.cashHandInPaymentId} is not null
        and ${table.cashHandInPaymentId} = ${table.paymentId}
        and ${table.statementAccountRef} is null and ${table.statementItemRef} is null
        and ${table.transferReference} is null)
      or
      (${table.channel} = 'bank_transfer' and ${table.cashHandInPaymentId} is null
        and ${table.statementAccountRef} is not null and ${table.statementAccountRef} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and ${table.statementItemRef} is not null and ${table.statementItemRef} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and ${table.transferReference} is not null)
    `
    ),
    pgPolicy('membership_payment_settlements_select', {
      for: 'select',
      using: sql`"membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_settlements"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_settlements"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
    )
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.id = "membership_payment_settlements"."payment_id"
    )`,
    }),
    pgPolicy('membership_payment_settlements_insert', {
      for: 'insert',
      withCheck: sql`"membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
    and "membership_payment_settlements"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
    and pg_catalog.btrim("membership_payment_settlements"."tenant_id") <> ''
    and exists (
      select 1 from public."user" actor
      where actor.tenant_id = "membership_payment_settlements"."tenant_id" and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
        and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
      for share of actor
    )
    and nullif(pg_catalog.current_setting('app.current_actor_role', true), '') in ('admin', 'tenant_admin') and "membership_payment_settlements"."verifier_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and "membership_payment_settlements"."issuer_id" <> nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
    and exists (
      select 1 from public.membership_payments parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.id = "membership_payment_settlements"."payment_id"
        and (parent.channel = 'bank_transfer' or exists (
          select 1 from public.branches office
          where office.tenant_id = parent.tenant_id
            and office.id = parent.office_id and office.is_active
          for share of office
        ))
        and parent.issued_at <= "membership_payment_settlements"."verified_at"
    )
    and ("membership_payment_settlements"."channel" = 'bank_transfer' or exists (
      select 1 from public.membership_cash_hand_ins parent
      where parent.tenant_id = "membership_payment_settlements"."tenant_id"
        and parent.legal_entity_id = "membership_payment_settlements"."legal_entity_id"
        and parent.payment_id = "membership_payment_settlements"."payment_id"
        and parent.handed_in_at <= "membership_payment_settlements"."verified_at"
    ))`,
    }),
  ]
).enableRLS();
