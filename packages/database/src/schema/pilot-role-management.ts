import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

// The generate command reads this file beside the application barrel. Private relations that no
// product code may import are declared through it, so they stay out of the barrel (0130).
export {
  privacyConfirmations,
  privacyMap,
  privacyMapLinks,
  privacyRequests,
  privacyRequestCases,
  privacyScopeRows,
} from './privacy-requests';

// Migration 0126 and journal parity manage the branch foreign keys in SQL.

export const pilotRoleBinding = pgTable(
  'pilot_role_binding',
  {
    legacyRoleWritersClosed: boolean('legacy_role_writers_closed').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    branchId: text('branch_id').notNull(),
  },
  table => [check('pilot_role_binding_closed_ck', sql`${table.legacyRoleWritersClosed} IS TRUE`)]
).enableRLS();

export const pilotRoleDelegations = pgTable(
  'pilot_role_delegations',
  {
    id: uuid('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    actorId: text('actor_id').notNull(),
    sessionId: text('session_id').notNull(),
    purpose: text('purpose').notNull(),
    approvalRef: text('approval_ref').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  table => [
    check('pilot_role_delegation_purpose_ck', sql`${table.purpose} = 'pilot_role_management'`),
    check(
      'pilot_role_delegation_window_ck',
      sql`${table.expiresAt} > ${table.issuedAt} AND ${table.expiresAt} <= ${table.issuedAt} + interval '10 minutes'`
    ),
    check('pilot_role_delegation_approval_ck', sql`length(btrim(${table.approvalRef})) > 0`),
  ]
).enableRLS();

export const pilotRoleReceipts = pgTable(
  'pilot_role_receipts',
  {
    tenantId: text('tenant_id').notNull(),
    actorId: text('actor_id').notNull(),
    operationKey: uuid('operation_key').notNull(),
    requestDigest: text('request_digest').notNull(),
    recordedAt: timestamp('recorded_at', { withTimezone: true }).defaultNow().notNull(),
  },
  table => [
    primaryKey({
      name: 'pilot_role_receipts_pk',
      columns: [table.tenantId, table.actorId, table.operationKey],
    }),
    check('pilot_role_receipt_digest_ck', sql`${table.requestDigest} ~ '^[a-f0-9]{64}$'`),
  ]
).enableRLS();

export const pilotRoleRosterApprovals = pgTable(
  'pilot_role_roster_approvals',
  {
    id: uuid('id').primaryKey(),
    rosterId: text('roster_id').notNull(),
    approvalRef: text('approval_ref').notNull(),
    tenantId: text('tenant_id').notNull(),
    branchId: text('branch_id').notNull(),
    userId: text('user_id').notNull(),
    decisionDigest: text('decision_digest').notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
  },
  table => [
    unique('pilot_role_roster_row_uq').on(table.tenantId, table.rosterId),
    check('pilot_role_roster_digest_ck', sql`${table.decisionDigest} ~ '^[a-f0-9]{64}$'`),
    check(
      'pilot_role_roster_approval_ck',
      sql`length(btrim(${table.rosterId})) > 0 AND length(btrim(${table.approvalRef})) > 0`
    ),
  ]
).enableRLS();
