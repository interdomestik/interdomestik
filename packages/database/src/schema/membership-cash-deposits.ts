import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { branches } from './rbac';
import { legalEntities } from './tenant-entity-decomposition';

export const membershipCashDeposits = pgTable(
  'membership_cash_deposits',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    officeId: text('office_id').notNull(),
    businessDate: date('business_date').notNull(),
    depositedOn: date('deposited_on').notNull(),
    bank: text('bank').notNull(),
    slipNumber: text('slip_number').notNull(),
    amount: bigint('amount_mkd_minor', { mode: 'bigint' }).notNull(),
    recorderId: text('recorder_id').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    reversesId: uuid('reverses_id'),
    replacesId: uuid('replaces_id'),
  },
  table => [
    uniqueIndex('membership_cash_deposits_slip_uq')
      .on(table.tenantId, table.bank, table.slipNumber)
      .where(sql`${table.replacesId} is null`),
    unique('membership_cash_deposits_reversal_uq').on(table.reversesId),
    unique('membership_cash_deposits_replacement_uq').on(table.replacesId),
    unique('membership_cash_deposits_tenant_id_uq').on(table.tenantId, table.id),
    unique('membership_cash_deposits_scope_uq').on(table.tenantId, table.id, table.recorderId),
    foreignKey({
      name: 'membership_cash_deposits_reverses_fk',
      columns: [table.tenantId, table.reversesId],
      foreignColumns: [table.tenantId, table.id],
    }),
    foreignKey({
      name: 'membership_cash_deposits_replaces_fk',
      columns: [table.tenantId, table.replacesId],
      foreignColumns: [table.tenantId, table.id],
    }),
    foreignKey({
      name: 'membership_cash_deposits_office_fk',
      columns: [table.tenantId, table.officeId],
      foreignColumns: [branches.tenantId, branches.id],
    }),
    foreignKey({
      name: 'membership_cash_deposits_entity_fk',
      columns: [table.tenantId, table.legalEntityId],
      foreignColumns: [legalEntities.tenantId, legalEntities.id],
    }),
    foreignKey({
      name: 'membership_cash_deposits_recorder_fk',
      columns: [table.tenantId, table.recorderId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_cash_deposits_facts_ck',
      sql`isfinite(${table.businessDate}) and isfinite(${table.depositedOn})
        and isfinite(${table.recordedAt}) and ${table.amount} > 0
        and (${table.replacesId} is not null or ${table.depositedOn} >= ${table.businessDate})
        and (${table.reversesId} is null or ${table.replacesId} is null)
        and ${table.bank} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'
        and ${table.slipNumber} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'`
    ),
  ]
).enableRLS();

export const membershipCashDepositVerifications = pgTable(
  'membership_cash_deposit_verifications',
  {
    depositId: uuid('deposit_id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    recorderId: text('recorder_id').notNull(),
    verifierId: text('verifier_id').notNull(),
    verifiedAt: timestamp('verified_at', { withTimezone: true }).defaultNow().notNull(),
  },
  table => [
    foreignKey({
      name: 'membership_cash_deposit_verifications_deposit_fk',
      columns: [table.tenantId, table.depositId, table.recorderId],
      foreignColumns: [
        membershipCashDeposits.tenantId,
        membershipCashDeposits.id,
        membershipCashDeposits.recorderId,
      ],
    }),
    foreignKey({
      name: 'membership_cash_deposit_verifications_actor_fk',
      columns: [table.tenantId, table.verifierId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_cash_deposit_verifications_distinct_ck',
      sql`${table.recorderId} <> ${table.verifierId} and isfinite(${table.verifiedAt})`
    ),
  ]
).enableRLS();

export const membershipCashCloseVariances = pgTable(
  'membership_cash_close_variances',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    officeId: text('office_id').notNull(),
    businessDate: date('business_date').notNull(),
    recordedBy: text('recorded_by').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
    operationKey: text('operation_key').notNull(),
    policyVersion: integer('policy_version').notNull(),
    collectedAmount: bigint('collected_amount_mkd_minor', { mode: 'bigint' }).notNull(),
    depositedAmount: bigint('deposited_amount_mkd_minor', { mode: 'bigint' }).notNull(),
  },
  table => [
    unique('membership_cash_close_variances_operation_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.officeId,
      table.businessDate,
      table.recordedBy,
      table.operationKey
    ),
    foreignKey({
      name: 'membership_cash_close_variances_office_fk',
      columns: [table.tenantId, table.officeId],
      foreignColumns: [branches.tenantId, branches.id],
    }),
    foreignKey({
      name: 'membership_cash_close_variances_entity_fk',
      columns: [table.tenantId, table.legalEntityId],
      foreignColumns: [legalEntities.tenantId, legalEntities.id],
    }),
    foreignKey({
      name: 'membership_cash_close_variances_actor_fk',
      columns: [table.tenantId, table.recordedBy],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_cash_close_variances_facts_ck',
      sql`isfinite(${table.businessDate}) and isfinite(${table.recordedAt})
        and ${table.policyVersion} > 0 and length(btrim(${table.operationKey})) between 1 and 255
        and ${table.collectedAmount} >= 0
        and ${table.collectedAmount} <> ${table.depositedAmount}`
    ),
  ]
).enableRLS();

// Only the input columns can be submitted by runtime. The database dispatcher clears the
// input before insertion and deletes the transient row after returning its receipt.
export const membershipCashOfficeRequests = pgTable(
  'membership_cash_office_requests',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: text('tenant_id').notNull(),
    actorId: text('actor_id').notNull(),
    operation: text('operation').notNull(),
    input: jsonb('input').$type<Record<string, unknown>>(),
    result: jsonb('result').$type<Record<string, unknown>>().notNull(),
  },
  table => [
    foreignKey({
      name: 'membership_cash_office_requests_actor_fk',
      columns: [table.tenantId, table.actorId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_cash_office_requests_facts_ck',
      sql`${table.operation} in ('deposit', 'verify', 'close')
        and ${table.input} is null and jsonb_typeof(${table.result}) = 'object'`
    ),
  ]
).enableRLS();
