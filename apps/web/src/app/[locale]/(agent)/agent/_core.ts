import type { LeadStage } from '@interdomestik/database/constants';
import {
  agentCommissions,
  crmDeals,
  crmLeads,
  subscriptions,
} from '@interdomestik/database/schema';
import type * as DatabaseModule from '@interdomestik/database';
import { and, count, eq, sql } from 'drizzle-orm';

type DatabaseClient = typeof DatabaseModule.db | DatabaseModule.TenantTransaction;

export interface AgentDashboardServices {
  db: DatabaseClient;
}

/**
 * V2: Logic for the Pro/V2 Agent Dashboard (using CRM schema).
 */
export async function getAgentDashboardV2StatsCore(
  params: { agentId: string; tenantId: string },
  services: AgentDashboardServices
) {
  const { agentId, tenantId } = params;
  const { db } = services;

  const STAGE_NEW: LeadStage = 'new';
  const STAGE_CONTACTED: LeadStage = 'contacted';

  const [newLeads] = await db
    .select({ count: count() })
    .from(crmLeads)
    .where(
      and(
        eq(crmLeads.tenantId, tenantId),
        eq(crmLeads.agentId, agentId),
        eq(crmLeads.stage, STAGE_NEW)
      )
    );

  const [contactedLeads] = await db
    .select({ count: count() })
    .from(crmLeads)
    .where(
      and(
        eq(crmLeads.tenantId, tenantId),
        eq(crmLeads.agentId, agentId),
        eq(crmLeads.stage, STAGE_CONTACTED)
      )
    );

  const [wonDeals] = await db
    .select({ count: count() })
    .from(crmDeals)
    .where(
      and(
        eq(crmDeals.tenantId, tenantId),
        eq(crmDeals.agentId, agentId),
        eq(crmDeals.stage, 'closed_won')
      )
    );

  const [totalCommission] = await db
    .select({ total: sql<number>`COALESCE(sum(${agentCommissions.amount}), 0)` })
    .from(agentCommissions)
    .where(
      and(
        eq(agentCommissions.tenantId, tenantId),
        eq(agentCommissions.agentId, agentId),
        eq(agentCommissions.status, 'paid')
      )
    );

  const [clientCount] = await db
    .select({ count: count() })
    .from(subscriptions)
    .where(and(eq(subscriptions.tenantId, tenantId), eq(subscriptions.referredByAgentId, agentId)));

  return {
    newLeads: Number(newLeads?.count ?? 0),
    contactedLeads: Number(contactedLeads?.count ?? 0),
    wonDeals: Number(wonDeals?.count ?? 0),
    totalPaidCommission: Number(totalCommission?.total ?? 0),
    clientCount: Number(clientCount?.count ?? 0),
  };
}
