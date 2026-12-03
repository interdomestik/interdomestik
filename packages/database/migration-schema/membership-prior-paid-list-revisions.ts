import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  integer,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
} from 'drizzle-orm/pg-core';

import { user } from '../src/schema/auth';
import { membershipImportLists } from '../src/schema/membership-import-lists';

export const membershipPriorPaidListRevisions = pgTable(
  'membership_prior_paid_list_revisions',
  {
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    listId: text('list_id').notNull(),
    origin: text('origin').notNull(),
    digest: text('digest').notNull(),
    revision: integer('revision').notNull(),
    eventKind: text('event_kind').notNull(),
    predecessorRevision: integer('predecessor_revision'),
    actorUserId: text('actor_user_id').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' }).notNull(),
    reasonCode: text('reason_code'),
  },
  table => [
    primaryKey({
      name: 'membership_prior_paid_list_revision_pk',
      columns: [table.tenantId, table.legalEntityId, table.listId, table.revision],
    }),
    unique('membership_prior_paid_list_revision_predecessor_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.listId,
      table.origin,
      table.digest,
      table.revision
    ),
    foreignKey({
      name: 'membership_prior_paid_list_revision_list_fk',
      columns: [table.tenantId, table.legalEntityId, table.listId, table.origin, table.digest],
      foreignColumns: [
        membershipImportLists.tenantId,
        membershipImportLists.legalEntityId,
        membershipImportLists.id,
        membershipImportLists.origin,
        membershipImportLists.digest,
      ],
    }),
    foreignKey({
      name: 'membership_prior_paid_list_revision_actor_fk',
      columns: [table.tenantId, table.actorUserId],
      foreignColumns: [user.tenantId, user.id],
    }),
    foreignKey({
      name: 'membership_prior_paid_list_revision_predecessor_fk',
      columns: [
        table.tenantId,
        table.legalEntityId,
        table.listId,
        table.origin,
        table.digest,
        table.predecessorRevision,
      ],
      foreignColumns: [
        table.tenantId,
        table.legalEntityId,
        table.listId,
        table.origin,
        table.digest,
        table.revision,
      ],
    }),
    check(
      'membership_prior_paid_list_revision_origin_ck',
      sql`${table.origin} in ('prior_paid_individual', 'prior_paid_company')`
    ),
    check('membership_prior_paid_list_revision_time_ck', sql`isfinite(${table.occurredAt})`),
    check(
      'membership_prior_paid_list_revision_event_ck',
      sql`(${table.revision} = 1 and ${table.eventKind} = 'approved'
        and ${table.predecessorRevision} is null and ${table.reasonCode} is null)
      or (${table.revision} = 2 and ${table.eventKind} = 'revoked'
        and ${table.predecessorRevision} is not null and ${table.predecessorRevision} = 1
        and ${table.reasonCode} is not null and ${table.reasonCode} ~ '^[a-z][a-z0-9_]{0,31}$')`
    ),
  ]
).enableRLS();
