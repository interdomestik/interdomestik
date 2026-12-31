import { inArray } from 'drizzle-orm';
import type * as schema from '../schema';
import { withDisposableClient } from '../disposable-client';
import { legalAcceptanceSeedIdentities } from '../seed-first-build';
import { TENANTS } from '../seed-golden/constants';
import type { SeedGoldenDb } from '../seed-golden/types';
import { insertLinkedCashAttempt } from '../testing/linked-cash-sale';
import { removeFixtureLeadSales } from '../testing/sale-cleanup';
import { publishFixtureSaleOffer } from '../testing/sale-offer';
import { goldenId } from './seed-ids';

/** The pilot plan of the golden seed costs nothing, and only a priced plan can be sold. */
const PILOT_SALE_PLAN = {
  id: 'e2e_pilot_plan_sale',
  tenantId: TENANTS.PILOT,
  name: 'Pilot Basic Membership',
  tier: 'basic' as const,
  price: '10.00',
};
const SOLD_PLANS = [
  [TENANTS.MK, 'golden_mk_plan_basic'],
  [TENANTS.KS, 'golden_ks_plan_basic'],
  [TENANTS.PILOT, PILOT_SALE_PLAN.id],
] as const;

/** PC04 resolves this seeded payment, and only a payment with its sale can be approved. */
const RESOLVED_LEAD = 'ks_a_cash_lead_2';

/**
 * E2E only: every agent tenant can sell one plan at today's checked rate, and the golden payment
 * that a test approves belongs to a sale.
 */
export async function seedSaleOffers(
  db: SeedGoldenDb,
  { membershipPlans, leadPaymentAttempts }: typeof schema
) {
  await db.insert(membershipPlans).values(PILOT_SALE_PLAN).onConflictDoNothing();
  await withDisposableClient(
    process.env.DATABASE_URL ?? '',
    { applicationName: 'wp07_seed_sale_offers' },
    async client => {
      for (const [tenantId, planId] of SOLD_PLANS)
        await publishFixtureSaleOffer(client, tenantId, planId);
      const attemptId = goldenId(`attempt_${RESOLVED_LEAD}`);
      // The link of a stored payment never changes, so the unlinked golden row is written anew.
      await db.delete(leadPaymentAttempts).where(inArray(leadPaymentAttempts.id, [attemptId]));
      await insertLinkedCashAttempt(client, {
        attemptId,
        leadId: goldenId(RESOLVED_LEAD),
        planId: 'golden_ks_plan_basic',
      });
    }
  );
}

/** Before a reseed: the leads of the seeded agents can be deleted only without their sales. */
export async function cleanSeededLeadSales() {
  const agents = legalAcceptanceSeedIdentities().map(({ id, tenantId }) => ({ id, tenantId }));
  await withDisposableClient(
    process.env.DATABASE_URL ?? '',
    { applicationName: 'wp07_seed_sale_cleanup' },
    client =>
      client.begin(async tx => {
        const leads = await tx<{ id: string }[]>`
          select distinct l.id from public.member_leads l
          join public.membership_sales s on (s.tenant_id, s.lead_id) = (l.tenant_id, l.id)
          join jsonb_to_recordset(${JSON.stringify(agents)}::text::jsonb)
            as agent(id text, "tenantId" text) on (agent."tenantId", agent.id) = (l.tenant_id, l.agent_id)`;
        await removeFixtureLeadSales(
          tx,
          leads.map(lead => lead.id)
        );
      })
  );
}
