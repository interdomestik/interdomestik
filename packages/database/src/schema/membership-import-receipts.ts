import { sql } from 'drizzle-orm';
import { check, pgTable, text, timestamp, unique } from 'drizzle-orm/pg-core';

// Cross-table references, partial indexes, runtime policies and FORCE are owned by 0127.
export const membershipImportReceipts = pgTable(
  'membership_import_receipts',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    operation: text('operation').notNull(),
    operationKey: text('operation_key').notNull(),
    actorId: text('actor_id').notNull(),
    assignmentId: text('assignment_id').notNull(),
    listId: text('list_id').notNull(),
    origin: text('origin').notNull(),
    digest: text('digest').notNull(),
    requestMac: text('request_mac').notNull(),
    outcome: text('outcome').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' }).notNull(),
    reasonCode: text('reason_code'),
    previousListId: text('previous_list_id'),
  },
  t => [
    unique('wp18_list_operation_uq').on(t.tenantId, t.listId, t.operation),
    check('wp18_origin_ck', sql`${t.origin} in ('prior_paid_individual', 'prior_paid_company')`),
    check('wp18_time_ck', sql`isfinite(${t.occurredAt})`),
    check(
      'wp18_key_ck',
      sql`${t.operationKey} ~ '[^[:space:]]' and length(${t.operationKey}) <= 255`
    ),
    check(
      'wp18_digest_ck',
      sql`${t.digest} ~ '^[0-9a-f]{64}$' and ${t.requestMac} ~ '^[0-9a-f]{64}$'`
    ),
    check(
      'wp18_outcome_ck',
      sql`(${t.operation} = 'submit' and ${t.outcome} = 'submitted' and ${t.reasonCode} is null)
        or (${t.operation} = 'decide' and (
          (${t.outcome} = 'approved' and ${t.reasonCode} is null)
          or (${t.outcome} = 'rejected' and ${t.reasonCode} is not null
            and ${t.reasonCode} in ('proof_invalid', 'agreement_ended', 'duplicate'))))`
    ),
    check(
      'wp18_previous_ck',
      sql`${t.previousListId} is null or (${t.operation} = 'submit' and ${t.previousListId} <> ${t.listId})`
    ),
  ]
).enableRLS();
