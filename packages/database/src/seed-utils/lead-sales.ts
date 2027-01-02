import { sql } from 'drizzle-orm';
import { legalAcceptanceSeedIdentities } from '../seed-first-build';
import { readDisposableTargetClass } from '../seed-target-classification';
import { cleanupByPrefixes } from './cleanup';

/**
 * Only for a disposable database, before a reseed: an interrupted test run can leave leads of the
 * seeded agents with a recorded sale. Sales are append-only, so the owner of the tables lifts their
 * guards for this one transaction; without it those leads could not be deleted.
 */
async function removeSeededLeadSales(db: Parameters<typeof cleanupByPrefixes>[0]) {
  const agents = legalAcceptanceSeedIdentities().map(({ id, tenantId }) => ({ id, tenantId }));
  const leads = sql`select l.id from public.member_leads l
    join jsonb_to_recordset(${JSON.stringify(agents)}::text::jsonb) as agent(id text, "tenantId" text)
      on (agent."tenantId", agent.id) = (l.tenant_id, l.agent_id)`;
  const sold = await db.execute(
    sql`select id from public.membership_sales where lead_id in (${leads}) limit 1`
  );
  if (sold.length === 0) return;
  await db.transaction(async tx => {
    await tx.execute(sql`alter table public.membership_sale_claims disable trigger user`);
    await tx.execute(sql`alter table public.membership_sales disable trigger user`);
    await tx.execute(sql`alter table public.membership_ledger_entries disable trigger user`);
    await tx.execute(
      sql`delete from public.lead_payment_attempts where sale_id is not null and lead_id in (${leads})`
    );
    await tx.execute(sql`delete from public.membership_ledger_entries where sale_id in (
      select id from public.membership_sales where lead_id in (${leads}))`);
    await tx.execute(sql`with removed as (
        delete from public.membership_sales where lead_id in (${leads})
        returning tenant_id, operation_key
      )
      delete from public.membership_sale_claims c using removed r
      where (c.tenant_id, c.operation_key) = (r.tenant_id, r.operation_key)`);
    await tx.execute(sql`alter table public.membership_ledger_entries enable trigger user`);
    await tx.execute(sql`alter table public.membership_sales enable trigger user`);
    await tx.execute(sql`alter table public.membership_sale_claims enable trigger user`);
  });
}

/** The golden clean-up. A hosted target keeps its sales, and a lead with one then stops the reseed. */
export async function cleanupSeededRows(
  db: Parameters<typeof cleanupByPrefixes>[0],
  schema: Parameters<typeof cleanupByPrefixes>[1],
  prefixes: Parameters<typeof cleanupByPrefixes>[2]
) {
  const { DATABASE_URL, DATABASE_URL_RLS = DATABASE_URL } = process.env;
  if (readDisposableTargetClass({ ...process.env, DATABASE_URL_RLS }))
    await removeSeededLeadSales(db);
  await cleanupByPrefixes(db, schema, prefixes);
}
