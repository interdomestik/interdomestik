import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  foreignKey,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { membershipBankAccounts } from './membership-bank-accounts';

const financeActor = sql`"membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
  and "membership_bank_statement_items"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
  and pg_catalog.btrim("membership_bank_statement_items"."tenant_id") <> ''
  and exists (
    select 1 from public."user" actor
    where actor.tenant_id = "membership_bank_statement_items"."tenant_id"
      and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
      and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
      and actor.role in ('admin', 'tenant_admin')
      and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
  )`;

export const membershipBankStatementItems = pgTable(
  'membership_bank_statement_items',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    accountRef: text('account_ref').notNull(),
    bankTransactionId: text('bank_transaction_id').notNull(),
    bookedOn: date('booked_on').notNull(),
    amount: bigint('amount_mkd_minor', { mode: 'bigint' }).notNull(),
    payerName: text('payer_name').notNull(),
    transferReference: text('transfer_reference').notNull(),
    recorderId: text('recorder_id').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true })
      .notNull()
      .default(sql`clock_timestamp()`),
    reversesItemId: uuid('reverses_item_id'),
  },
  table => [
    unique('membership_bank_statement_items_transaction_uq').on(
      table.tenantId,
      table.accountRef,
      table.bankTransactionId
    ),
    unique('membership_bank_statement_items_match_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.accountRef,
      table.bankTransactionId,
      table.transferReference,
      table.amount
    ),
    unique('membership_bank_statement_items_scope_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.accountRef,
      table.id,
      table.transferReference,
      table.amount
    ),
    unique('membership_bank_statement_items_reversal_uq').on(table.reversesItemId),
    foreignKey({
      name: 'membership_bank_statement_items_account_fk',
      columns: [table.tenantId, table.legalEntityId, table.accountRef],
      foreignColumns: [
        membershipBankAccounts.tenantId,
        membershipBankAccounts.legalEntityId,
        membershipBankAccounts.accountRef,
      ],
    }),
    foreignKey({
      name: 'membership_bank_statement_items_recorder_fk',
      columns: [table.tenantId, table.recorderId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'membership_bank_statement_items_reversal_fk',
      columns: [
        table.tenantId,
        table.legalEntityId,
        table.accountRef,
        table.reversesItemId,
        table.transferReference,
        table.amount,
      ],
      foreignColumns: [
        table.tenantId,
        table.legalEntityId,
        table.accountRef,
        table.id,
        table.transferReference,
        table.amount,
      ],
    }),
    check(
      'membership_bank_statement_items_facts_ck',
      sql`
      ${table.amount} > 0 and isfinite(${table.bookedOn}) and isfinite(${table.recordedAt})
      and ${table.bookedOn} <= (${table.recordedAt} at time zone 'Europe/Skopje')::date
      and ${table.payerName} = btrim(${table.payerName})
      and char_length(${table.payerName}) between 1 and 160
      and ${table.bankTransactionId} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and ${table.transferReference} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
      and (${table.reversesItemId} is null or ${table.reversesItemId} <> ${table.id})
    `
    ),
    pgPolicy('membership_bank_statement_items_select', { for: 'select', using: financeActor }),
    pgPolicy('membership_bank_statement_items_insert', {
      for: 'insert',
      withCheck: sql`${financeActor}
        and "membership_bank_statement_items"."recorder_id" = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
        and exists (
          select 1 from public.membership_bank_accounts account
          where account.tenant_id = "membership_bank_statement_items"."tenant_id"
            and account.legal_entity_id = "membership_bank_statement_items"."legal_entity_id"
            and account.account_ref = "membership_bank_statement_items"."account_ref"
            and (account.active or "membership_bank_statement_items"."reverses_item_id" is not null)
        )`,
    }),
  ]
).enableRLS();
