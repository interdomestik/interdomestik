import { sql } from 'drizzle-orm';
import { check, date, foreignKey, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { user } from './auth';

export const membershipPeriods = pgTable(
  'membership_periods',
  {
    id: uuid('id').primaryKey(),
    tenantId: text('tenant_id').notNull(),
    memberUserId: text('member_user_id').notNull(),
    startsOn: date('starts_on').notNull(),
    endsBefore: date('ends_before').notNull(),
  },
  table => [
    unique('membership_periods_tenant_id_uq').on(table.tenantId, table.id),
    foreignKey({
      name: 'membership_periods_tenant_member_fk',
      columns: [table.tenantId, table.memberUserId],
      foreignColumns: [user.tenantId, user.id],
    }),
    check(
      'membership_periods_finite_window_ck',
      sql`isfinite(${table.startsOn}) and isfinite(${table.endsBefore}) and ${table.startsOn} < ${table.endsBefore}`
    ),
  ]
).enableRLS();
