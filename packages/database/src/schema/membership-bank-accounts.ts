import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, pgPolicy, pgTable, text, unique } from 'drizzle-orm/pg-core';

import { legalEntities } from './tenant-entity-decomposition';

export const membershipBankAccounts = pgTable(
  'membership_bank_accounts',
  {
    tenantId: text('tenant_id').notNull(),
    legalEntityId: text('legal_entity_id').notNull(),
    accountRef: text('account_ref').notNull(),
    active: boolean('active').notNull().default(true),
  },
  table => [
    unique('membership_bank_accounts_ref_uq').on(table.tenantId, table.accountRef),
    unique('membership_bank_accounts_entity_uq').on(
      table.tenantId,
      table.legalEntityId,
      table.accountRef
    ),
    foreignKey({
      name: 'membership_bank_accounts_entity_fk',
      columns: [table.tenantId, table.legalEntityId],
      foreignColumns: [legalEntities.tenantId, legalEntities.id],
    }),
    check(
      'membership_bank_accounts_ref_ck',
      sql`${table.accountRef} ~ '^[A-Za-z0-9][A-Za-z0-9./_-]{0,63}$'`
    ),
    pgPolicy('membership_bank_accounts_select', {
      for: 'select',
      using: sql`"membership_bank_accounts"."tenant_id" = nullif(pg_catalog.current_setting('app.current_tenant_id', true), '')
        and "membership_bank_accounts"."tenant_id" = nullif(pg_catalog.current_setting('app.current_access_tenant_id', true), '')
        and pg_catalog.btrim("membership_bank_accounts"."tenant_id") <> ''
        and exists (
          select 1 from public."user" actor
          where actor.tenant_id = "membership_bank_accounts"."tenant_id"
            and actor.id = nullif(pg_catalog.current_setting('app.current_actor_id', true), '')
            and actor.role = nullif(pg_catalog.current_setting('app.current_actor_role', true), '')
            and actor.role in ('admin', 'tenant_admin')
            and actor.branch_id is not distinct from nullif(pg_catalog.current_setting('app.current_actor_branch_id', true), '')
        )`,
    }),
  ]
).enableRLS();
