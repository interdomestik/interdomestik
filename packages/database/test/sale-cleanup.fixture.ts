import type postgres from 'postgres';
import { inSequence } from './activity-access-rls.support';

/**
 * Recorded sales are append-only, so a lead with a linked sale cannot simply be deleted. The owner
 * of a disposable test database lifts the guards of these tables inside one transaction, in the
 * order in which a sale writes them, and restores them before it commits.
 */
async function withoutGuards(
  tx: postgres.TransactionSql,
  tables: readonly string[],
  work: () => Promise<void>
) {
  await tx.unsafe(
    tables.map(table => `alter table public.${table} disable trigger user`).join(';')
  );
  await work();
  await tx.unsafe(tables.map(table => `alter table public.${table} enable trigger user`).join(';'));
}

const saleTables = [
  'membership_sale_claims',
  'membership_sales',
  'membership_ledger_entries',
] as const;
/** In the order of deletion: a table stands before the ones it refers to. */
const offerTables = [
  'exchange_rate_verifications',
  'exchange_rate_check_events',
  'exchange_rate_check_windows',
  'exchange_rate_verification_limits',
  'exchange_rates',
  'exchange_rate_books',
  'membership_plan_versions',
  'legal_entities',
] as const;

/** Removes the payment attempts of test leads together with the sales they are linked to. */
export async function removeFixtureLeadSales(
  tx: postgres.TransactionSql,
  leadIds: readonly string[]
) {
  const ids = [...leadIds];
  await tx`delete from public.lead_payment_attempts where lead_id = any(${ids}::text[])`;
  const sales = await tx<{ id: string }[]>`select id from public.membership_sales
    where lead_id = any(${ids}::text[])`;
  if (sales.length === 0) return;
  const saleIds = sales.map(sale => sale.id);
  await withoutGuards(tx, saleTables, async () => {
    await tx`delete from public.membership_ledger_entries where sale_id = any(${saleIds}::text[])`;
    await tx`with removed as (
        delete from public.membership_sales where id = any(${saleIds}::text[])
        returning tenant_id, operation_key
      )
      delete from public.membership_sale_claims c using removed r
      where (c.tenant_id, c.operation_key) = (r.tenant_id, r.operation_key)`;
  });
}

/** Removes every sale and sale offer of whole test tenants, before their leads, plans and users. */
export async function removeFixtureTenantSales(client: postgres.Sql, tenantIds: readonly string[]) {
  const ids = [...tenantIds];
  await client.begin(async tx => {
    const rates = await tx`select from public.exchange_rates where tenant_id = any(${ids}::text[])`;
    if (rates.length === 0) return;
    const leads = await tx<{ id: string }[]>`select id from public.member_leads
      where tenant_id = any(${ids}::text[])`;
    await removeFixtureLeadSales(
      tx,
      leads.map(lead => lead.id)
    );
    await withoutGuards(tx, offerTables, async () => {
      await inSequence(
        offerTables.map(
          table => () =>
            tx`delete from ${tx('public.' + table)} where tenant_id = any(${ids}::text[])`
        )
      );
    });
  });
}
