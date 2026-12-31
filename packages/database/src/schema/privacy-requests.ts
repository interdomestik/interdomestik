import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

// WP-13c slice 1. Private to the privacy commands: FORCE RLS, the policies, the
// roles, the SECURITY DEFINER functions and the two keys to `user` and `claim` are SQL-managed. No runtime role gets a grant, so
// product code cannot read these tables; they stay outside the application schema barrel.

/** One request of one person for a copy or an erasure, opened by the database operator. */
export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    userId: text('user_id').notNull(),
    kind: text('kind').notNull(),
    // sha256 of `number:e-mail`; the address itself is not stored.
    proof: text('proof').notNull(),
    openedBy: text('opened_by').notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
    // Counts the scopes built for this request; a hand check is good for one of them.
    scopeRun: integer('scope_run').default(0).notNull(),
    // A finding waits for the request lock, then records the check and clears any prior approval.
    // Only a check that found zero can clear the current scope for use.
    rolesCheckedBy: text('roles_checked_by'),
    rolesCheckedAt: timestamp('roles_checked_at', { withTimezone: true }),
    rolesFound: integer('roles_found'),
    rolesCheckedRun: integer('roles_checked_run'),
    rolesCheckedBinding: text('roles_checked_binding'),
    state: text('state').default('open').notNull(),
    approvedBy: text('approved_by'),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    approvedScopeRun: integer('approved_scope_run'),
    approvedDigest: text('approved_digest'),
    exportAuditId: text('export_audit_id'),
  },
  table => [
    unique('privacy_requests_tenant_id_uq').on(table.tenantId, table.id),
    check('privacy_requests_number_ck', sql`length(btrim(${table.id})) > 0`),
    check(
      'privacy_requests_roles_ck',
      sql`${table.rolesCheckedRun} is null or (${table.rolesFound} is not distinct from 0 and ${table.rolesCheckedAt} is not null and ${table.rolesCheckedBy} is not null and ${table.rolesCheckedBy} <> ${table.openedBy})`
    ),
    check('privacy_requests_kind_ck', sql`${table.kind} in ('export', 'erase')`),
    check('privacy_requests_proof_ck', sql`${table.proof} ~ '^[0-9a-f]{64}$'`),
    check('privacy_requests_role_binding_ck', sql`${table.rolesCheckedBinding} ~ '^[0-9a-f]{64}$'`),
  ]
).enableRLS();

/** Individual DPO decisions for one approved scope generation. */
export const privacyConfirmations = pgTable(
  'privacy_confirmations',
  {
    tenantId: text('tenant_id').notNull(),
    requestId: text('request_id').notNull(),
    scopeRun: integer('scope_run').notNull(),
    kind: text('kind').notNull(),
    itemKey: text('item_key').notNull(),
    digest: text('digest').notNull(),
  },
  table => [
    primaryKey({
      name: 'privacy_confirmations_pk',
      columns: [table.tenantId, table.requestId, table.scopeRun, table.kind, table.itemKey],
    }),
    foreignKey({
      name: 'privacy_confirmations_request_fk',
      columns: [table.tenantId, table.requestId],
      foreignColumns: [privacyRequests.tenantId, privacyRequests.id],
    }),
    check('privacy_confirmations_kind_ck', sql`${table.kind} in ('row', 'file', 'policy_values')`),
  ]
).enableRLS();

/** The cases that the request names: for an erasure, closed cases of the person only. */
export const privacyRequestCases = pgTable(
  'privacy_request_cases',
  {
    tenantId: text('tenant_id').notNull(),
    requestId: text('request_id').notNull(),
    claimId: text('claim_id').notNull(),
  },
  table => [
    primaryKey({
      name: 'privacy_request_cases_pk',
      columns: [table.tenantId, table.requestId, table.claimId],
    }),
    foreignKey({
      name: 'privacy_request_cases_request_fk',
      columns: [table.tenantId, table.requestId],
      foreignColumns: [privacyRequests.tenantId, privacyRequests.id],
    }),
  ]
).enableRLS();

/** What the command knows of every table of `public`; compared with the catalogue at each run. */
export const privacyMap = pgTable('privacy_map', {
  tableName: text('table_name').primaryKey(),
  holds: text('holds').notNull(),
  action: text('action').notNull(),
  readable: boolean('readable').notNull(),
  noKey: boolean('no_key').notNull(),
  step: smallint('step').notNull(),
  keyColumns: text('key_columns').array().notNull(),
  entityNames: text('entity_names').array().notNull(),
  // Catalogue inventory, including tables with no row access.
  textColumns: text('text_columns').array().notNull(),
}).enableRLS();

/** The keys by which a row is the person's. `parent_table` `*`: the type column names the parent. */
export const privacyMapLinks = pgTable(
  'privacy_map_links',
  {
    tableName: text('table_name')
      .notNull()
      .references(() => privacyMap.tableName),
    columnName: text('column_name').notNull(),
    parentTable: text('parent_table').notNull(),
    typeColumn: text('type_column'),
    mode: text('mode').notNull(),
  },
  table => [
    primaryKey({
      name: 'privacy_map_links_pk',
      columns: [table.tableName, table.columnName, table.parentTable],
    }),
  ]
).enableRLS();

/** The rows of one request: table and key only, never a value of the row. */
export const privacyScopeRows = pgTable(
  'privacy_scope_rows',
  {
    tenantId: text('tenant_id').notNull(),
    requestId: text('request_id').notNull(),
    tableName: text('table_name').notNull(),
    rowKey: text('row_key').array().notNull(),
    action: text('action').notNull(),
    // True: proven by a key of the map. False: it only names the person, or waits for the DPO.
    own: boolean('own').notNull(),
    keyColumn: text('key_column').notNull(),
    parentTable: text('parent_table').notNull(),
  },
  table => [
    primaryKey({
      name: 'privacy_scope_rows_pk',
      columns: [table.tenantId, table.requestId, table.tableName, table.rowKey],
    }),
    foreignKey({
      name: 'privacy_scope_rows_request_fk',
      columns: [table.tenantId, table.requestId],
      foreignColumns: [privacyRequests.tenantId, privacyRequests.id],
    }),
  ]
).enableRLS();
