import { sql } from 'drizzle-orm';
import { check, integer, pgTable, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { sponsorTenantPolicy } from './sponsors';
import { tenants } from './tenants';

export const notificationDeliveryOutcomes = pgTable(
  'notification_delivery_outcomes',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id),
    id: uuid('id').notNull(),
    kind: text('kind', {
      enum: [
        'cash_needs_info',
        'cash_rejected',
        'password_reset',
        'sign_in_code',
        'activation',
        'recovery_current',
        'recovery_replacement',
        'inbox_write',
      ],
    }).notNull(),
    channel: text('channel', { enum: ['email', 'in_app'] }).notNull(),
    state: text('state', {
      enum: ['reserved', 'dispatching', 'sent', 'failed', 'skipped', 'unconfirmed'],
    })
      .notNull()
      .default('reserved'),
    causeCode: text('cause_code', {
      enum: [
        'schedule_failed',
        'schedule_expired',
        'locale_unavailable',
        'preparation_failed',
        'transport_unavailable',
        'provider_refused',
        'inbox_write_failed',
        'inbox_restriction_failed',
        'recipient_ineligible',
        'suppressed',
        'expired',
        'acceptance_unknown',
        'finish_missing',
      ],
    }),
    attempts: integer('attempts').notNull().default(0),
    // The 0133 insert trigger stamps both timestamps with clock_timestamp().
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' })
      .notNull()
      .defaultNow(),
    finishedAt: timestamp('finished_at', { withTimezone: true, mode: 'string' }),
    leaseToken: uuid('lease_token'),
    finishLease: uuid('finish_lease'),
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'string' }),
  },
  t => [
    uniqueIndex('notification_delivery_outcomes_tenant_id_id_uq').on(t.tenantId, t.id),
    // Migration 0133 manages the descending list index with bytewise UUID-text ordering.
    check(
      'notification_delivery_outcomes_identity_ck',
      sql`${t.tenantId} ~ '[^[:space:]]' and ${t.id} <> '00000000-0000-0000-0000-000000000000'::uuid`
    ),
    check(
      'notification_delivery_outcomes_kind_ck',
      sql`${t.kind} in (
      'cash_needs_info', 'cash_rejected', 'password_reset', 'sign_in_code', 'activation',
      'recovery_current', 'recovery_replacement', 'inbox_write')`
    ),
    check(
      'notification_delivery_outcomes_channel_ck',
      sql`${t.channel} =
      case when ${t.kind} = 'inbox_write' then 'in_app' else 'email' end`
    ),
    check(
      'notification_delivery_outcomes_cause_ck',
      sql`(case
      when ${t.state} = 'failed' and ${t.channel} = 'in_app'
        then ${t.causeCode} in ('inbox_write_failed', 'inbox_restriction_failed')
      when ${t.state} = 'failed'
        then ${t.causeCode} in ('schedule_failed', 'schedule_expired', 'locale_unavailable',
          'preparation_failed', 'transport_unavailable', 'provider_refused')
      when ${t.state} = 'skipped' then ${t.causeCode} in ('recipient_ineligible', 'suppressed', 'expired')
      when ${t.state} = 'unconfirmed' then ${t.causeCode} in ('acceptance_unknown', 'finish_missing')
      when ${t.state} in ('reserved', 'dispatching', 'sent') then ${t.causeCode} is null
      else false end) is true`
    ),
    check(
      'notification_delivery_outcomes_attempts_ck',
      sql`${t.attempts} between 0 and 1
      and (${t.channel} <> 'in_app' or ${t.attempts} = 0)
      and (${t.state} <> 'reserved' or ${t.attempts} = 0)
      and (${t.state} not in ('dispatching', 'unconfirmed') or ${t.attempts} = 1)`
    ),
    check(
      'notification_delivery_outcomes_clock_ck',
      sql`${t.updatedAt} >= ${t.createdAt}
      and case when ${t.state} in ('reserved', 'dispatching') then ${t.finishedAt} is null
        else ${t.finishedAt} is not null and ${t.finishedAt} = ${t.updatedAt} end`
    ),
    check(
      'notification_delivery_outcomes_lease_ck',
      sql`${t.finishLease} is null and
      case when ${t.state} = 'dispatching'
        then ${t.leaseToken} is not null and ${t.leaseToken} <> '00000000-0000-0000-0000-000000000000'::uuid and ${t.leaseUntil} is not null
          and ${t.leaseUntil} = ${t.updatedAt} + interval '2 minutes'
        else ${t.leaseToken} is null and ${t.leaseUntil} is null end`
    ),
    sponsorTenantPolicy('notification_delivery_outcomes_tenant_policy', t.tenantId),
  ]
).enableRLS();
