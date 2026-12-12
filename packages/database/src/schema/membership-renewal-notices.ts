import { sql } from 'drizzle-orm';
import {
  check,
  date,
  foreignKey,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { user } from './auth';
import { membershipPeriods } from './membership-periods';
import { subscriptions } from './subscriptions';
import { tenants } from './tenants';

/**
 * WP-14: the delivery record of the 30-day membership renewal notice. One row per member and
 * membership period, queued, claimed under a lease, then sent, skipped or failed (R-11). The
 * source is the member's subscription period until WP-07 writes `membership_periods`; the
 * check allows exactly one source so the later period rows need no second migration. The runtime
 * insert policy admits only the subscription source: the period branch (whose foreign key does not
 * bind the member) is opened by the reviewed WP-07 writer migration, not before.
 */
export const membershipRenewalNotices = pgTable(
  'membership_renewal_notices',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    memberUserId: text('member_user_id').notNull(),
    subscriptionId: text('subscription_id'),
    periodId: uuid('period_id'),
    periodEnd: date('period_end').notNull(),
    state: text('state', { enum: ['queued', 'claimed', 'sent', 'skipped', 'failed'] })
      .notNull()
      .default('queued'),
    // The lease capability: the runtime role writes it at claim time but has no SELECT on it
    // (column-scoped grants), so it can never read it back, filter on it or RETURN it.
    leaseToken: uuid('lease_token'),
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'string' }),
    // The write-only proof: the holder of a live lease presents its token here to authorize,
    // record an outcome, requeue, fail or finish; the guard checks it against the stored token and
    // the lease clock, and never stores it. Also unreadable by the runtime role.
    finishLease: uuid('finish_lease'),
    authorizedAt: timestamp('authorized_at', { withTimezone: true, mode: 'string' }),
    transportDeadline: timestamp('transport_deadline', { withTimezone: true, mode: 'string' }),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
    terminalAt: timestamp('terminal_at', { withTimezone: true, mode: 'string' }),
    lastErrorCode: text('last_error_code'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .defaultNow()
      .notNull(),
  },
  table => [
    unique('membership_renewal_notices_tenant_id_id_uq').on(table.tenantId, table.id),
    unique('membership_renewal_notices_subscription_period_uq').on(
      table.tenantId,
      table.subscriptionId,
      table.periodEnd
    ),
    unique('membership_renewal_notices_period_uq').on(table.tenantId, table.periodId),
    index('membership_renewal_notices_due_idx').on(
      table.tenantId,
      table.state,
      table.nextAttemptAt
    ),
    foreignKey({
      name: 'membership_renewal_notices_subscription_fk',
      columns: [table.tenantId, table.subscriptionId, table.memberUserId],
      foreignColumns: [subscriptions.tenantId, subscriptions.id, subscriptions.userId],
    }),
    foreignKey({
      name: 'membership_renewal_notices_period_fk',
      columns: [table.tenantId, table.periodId],
      foreignColumns: [membershipPeriods.tenantId, membershipPeriods.id],
    }),
    foreignKey({
      name: 'membership_renewal_notices_member_fk',
      columns: [table.tenantId, table.memberUserId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_renewal_notices_source_ck',
      sql`num_nonnulls(${table.subscriptionId}, ${table.periodId}) = 1`
    ),
    check(
      'membership_renewal_notices_terminal_ck',
      sql`(${table.state} in ('sent', 'skipped', 'failed')) = (${table.terminalAt} is not null)`
    ),
    check(
      'membership_renewal_notices_lease_ck',
      sql`(${table.state} = 'claimed') = (${table.leaseToken} is not null and ${table.leaseUntil} is not null)
        and (${table.authorizedAt} is null) = (${table.transportDeadline} is null)
        and (${table.authorizedAt} is null or ${table.state} = 'claimed')`
    ),
    check(
      'membership_renewal_notices_state_ck',
      sql`${table.state} in ('queued', 'claimed', 'sent', 'skipped', 'failed')`
    ),
    check('membership_renewal_notices_attempts_ck', sql`${table.attempts} between 0 and 8`),
    // Reads and updates are scoped to the access tenant; a runtime insert can only create a
    // fresh queued notice, so the state, lease and attempts cannot be forged on insert.
    pgPolicy('membership_renewal_notices_select', {
      as: 'permissive',
      for: 'select',
      to: 'public',
      using: sql`${table.tenantId} = (select current_setting('app.current_access_tenant_id', true))::text`,
    }),
    pgPolicy('membership_renewal_notices_insert', {
      as: 'permissive',
      for: 'insert',
      to: 'public',
      withCheck: sql`${table.tenantId} = (select current_setting('app.current_access_tenant_id', true))::text
        and ${table.periodId} is null
        and ${table.state} = 'queued' and ${table.attempts} = 0
        and ${table.leaseToken} is null and ${table.leaseUntil} is null
        and ${table.authorizedAt} is null and ${table.transportDeadline} is null
        and ${table.terminalAt} is null and ${table.lastErrorCode} is null`,
    }),
    pgPolicy('membership_renewal_notices_update', {
      as: 'permissive',
      for: 'update',
      to: 'public',
      using: sql`${table.tenantId} = (select current_setting('app.current_access_tenant_id', true))::text`,
      withCheck: sql`${table.tenantId} = (select current_setting('app.current_access_tenant_id', true))::text`,
    }),
  ]
).enableRLS();
