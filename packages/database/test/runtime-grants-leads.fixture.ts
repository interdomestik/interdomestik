import type postgres from 'postgres';
import {
  buildCashStatesToSeed,
  buildConvertedMembershipToSeed,
} from '../src/seed-golden/cash-states';
import { TENANTS } from '../src/seed-golden/constants';
import { runSeedGoldenSteps, seedGoldenModules } from '../src/seed-golden/index';
import { buildLeadsToSeed } from '../src/seed-golden/leads';
import type { SeedGoldenContext } from '../src/seed-golden/types';
import { agentCapturedLead } from '../src/seed-utils/lead-consent';
import { goldenId } from '../src/seed-utils/seed-ids';
import { runSequentially } from './in-order';
import { insertFixtureLeadSale } from './linked-cash-sale.fixture';

export function runLinkedGoldenSteps(admin: postgres.Sql, context: SeedGoldenContext) {
  return runSeedGoldenSteps(context, {
    ...seedGoldenModules,
    leads: leadContext => seedLinkedGoldenLeads(admin, leadContext),
  });
}

/** Keeps the golden lead states while seeding them as writes under the current schema. */
async function seedLinkedGoldenLeads(admin: postgres.Sql, { at, db, schema }: SeedGoldenContext) {
  type Lead = typeof schema.memberLeads.$inferInsert;
  type Attempt = Omit<typeof schema.leadPaymentAttempts.$inferInsert, 'amount' | 'currency'>;

  async function seed(lead: Lead, attempt: Attempt) {
    await db.insert(schema.memberLeads).values(lead);
    const { saleId, amount, currency } = await insertFixtureLeadSale(admin, lead.id);
    await db.insert(schema.leadPaymentAttempts).values({ ...attempt, saleId, amount, currency });
  }

  const ksLeads = buildLeadsToSeed();
  await runSequentially(ksLeads, lead =>
    seed(
      {
        id: goldenId(lead.id),
        tenantId: lead.tenant,
        branchId: lead.branch,
        ...agentCapturedLead(goldenId(lead.agent), at()),
        firstName: 'Demo',
        lastName: `Lead ${lead.id}`,
        email: `${lead.id}@example.com`,
        phone: lead.phone,
        status: 'payment_pending',
      },
      {
        id: goldenId(`attempt_${lead.id}`),
        tenantId: lead.tenant,
        leadId: goldenId(lead.id),
        method: 'cash',
        status: 'pending',
        createdAt: at(-(ksLeads.indexOf(lead) + 1) * 2 * 24 * 60 * 60 * 1000),
      }
    )
  );

  const mkLead = goldenId('lead_balkan');
  await seed(
    {
      id: mkLead,
      tenantId: TENANTS.MK,
      branchId: 'mk_branch_a',
      ...agentCapturedLead(goldenId('agent_balkan_1'), at()),
      firstName: 'Balkan',
      lastName: 'Lead',
      email: 'lead.balkan@example.com',
      phone: '+38970111222',
      status: 'payment_pending',
    },
    {
      id: goldenId('pay_attempt_balkan'),
      tenantId: TENANTS.MK,
      leadId: mkLead,
      method: 'cash',
      status: 'pending',
      createdAt: at(),
    }
  );
  await runSequentially(buildCashStatesToSeed(), ({ lead, attempt }) => seed(lead, attempt));
  const { subscription, card } = buildConvertedMembershipToSeed();
  await db.insert(schema.subscriptions).values(subscription);
  await db.insert(schema.membershipCards).values(card);
}
