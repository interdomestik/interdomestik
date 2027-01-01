import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { bindFixtureTenant, publishFixtureSaleOffer } from './sale-offer.fixture';

type LinkedAttempt = {
  attemptId: string;
  leadId: string;
  planId?: string;
  status?: string;
  verifiedBy?: string;
};

/** Records one live cash sale of a lead through the guards of the database, with its charge. */
export async function insertFixtureLeadSale(
  client: postgres.Sql,
  leadId: string,
  { planId, channel = 'cash' }: { planId?: string; channel?: 'cash' | 'bank_transfer' } = {}
) {
  const [lead] = await client<{ tenant_id: string; agent_id: string; branch_id: string }[]>`
    select tenant_id, agent_id, branch_id from public.member_leads where id = ${leadId}`;
  if (!lead) throw new Error(`Lead ${leadId} is missing`);
  const { tenant_id: tenantId } = lead;
  const offer = await publishFixtureSaleOffer(client, tenantId, planId);
  const saleId = randomUUID();
  const operationKey = randomUUID();
  await client.begin('isolation level read committed', async tx => {
    await bindFixtureTenant(tx, tenantId);
    await tx`insert into public.membership_sale_claims
      (tenant_id, operation_key, request_hash, claimed_at)
      values (${tenantId}, ${operationKey}, public.membership_individual_sale_hash('lead', ${leadId},
        ${offer.plan_version_id}, ${offer.terms_version}, ${offer.rate_id},
        ${offer.amount_mkd_minor}::bigint, ${channel}), clock_timestamp())`;
    await tx`insert into public.membership_sales
      (id, tenant_id, kind, plan_version_id, plan_id, legal_entity_id, governing_law, terms_version,
        price_currency, price_minor, list_price_minor, plan_tier, plan_members_included,
        rate_id, rate_book_id, rate, rate_base, rate_quote, rate_effective_on, amount_mkd_minor,
        channel, sold_by, operation_key, request_hash, buyer_kind, lead_id, agent_id, branch_id)
      select ${saleId}, r.tenant_id, 'individual', ${offer.plan_version_id}, ${offer.plan_id},
        ${offer.entity_id}, ${offer.governing_law}, ${offer.terms_version}, 'EUR',
        ${offer.price_minor}::bigint, ${offer.price_minor}::bigint, ${offer.tier},
        ${offer.members_included}, r.id, r.book_id, r.rate, r.base, r.quote, r.effective_on,
        ${offer.amount_mkd_minor}::bigint, ${channel}, ${lead.agent_id}, ${operationKey},
        c.request_hash, 'lead', ${leadId}, ${lead.agent_id}, ${lead.branch_id}
      from public.exchange_rates r join public.membership_sale_claims c
        on c.tenant_id = r.tenant_id and c.operation_key = ${operationKey}
      where r.tenant_id = ${tenantId} and r.id = ${offer.rate_id}`;
  });
  return { saleId, tenantId, amount: Number(offer.amount_mkd_minor), currency: 'MKD' };
}

/** The one way a test gets a cash attempt that may be approved or converted: with a real sale. */
export async function insertLinkedCashAttempt(client: postgres.Sql, attempt: LinkedAttempt) {
  const { attemptId, leadId, planId, status = 'pending', verifiedBy } = attempt;
  const sale = await insertFixtureLeadSale(client, leadId, { planId });
  await client.begin(async tx => {
    await bindFixtureTenant(tx, sale.tenantId);
    await tx`insert into public.lead_payment_attempts
      (id, tenant_id, lead_id, sale_id, method, status, amount, currency, verified_by, verified_at,
        updated_at)
      values (${attemptId}, ${sale.tenantId}, ${leadId}, ${sale.saleId}, 'cash', ${status},
        ${sale.amount}, ${sale.currency}, ${verifiedBy ?? null},
        case when ${verifiedBy ?? null}::text is not null then now() end, now())`;
  });
  return sale;
}
