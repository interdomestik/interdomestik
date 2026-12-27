import { getAgentLeadDetailsCore } from '@/app/[locale]/(agent)/agent/leads/[id]/_core';
import { getAgentCrmStatsCore } from '@/app/[locale]/(agent)/agent/crm/_core';
import { getAgentLeadsCore } from '@/app/[locale]/(agent)/agent/leads/_core';
import { getAgentMemberCount } from '@interdomestik/domain-agent';
import type { CrmActorContext } from '@interdomestik/domain-crm/context';
import { getAgentDashboardV2StatsCore } from '@/app/[locale]/(agent)/agent/_core';

import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

/**
 * The members-list count is reserved for a principal whose session role is agent. Users admitted
 * through an explicit agent grant keep the dashboard's own client count instead of failing the page.
 */
function readsMembersListCount(authority: TenantAuthority, agentId: string): boolean {
  const { principal } = readTenantAuthority(authority);
  return principal?.userId === agentId && principal.role === 'agent';
}

export async function readAgentDashboardV2Stats(args: {
  agentId: string;
  authority: TenantAuthority;
}) {
  const { agentId, authority } = args;
  const { tenantId } = readTenantAuthority(authority);
  const membersListCount = readsMembersListCount(authority, agentId)
    ? getAgentMemberCount({ agentId, authority })
    : null;
  const [stats, clientCount] = await Promise.all([
    withTenantAuthority(authority, tx =>
      getAgentDashboardV2StatsCore({ agentId, tenantId }, { db: tx })
    ),
    membersListCount,
  ]);
  return { ...stats, clientCount: clientCount ?? stats.clientCount };
}

export function readAgentDashboardBranch(args: { branchId: string; authority: TenantAuthority }) {
  const { branchId, authority } = args;
  const { tenantId } = readTenantAuthority(authority);
  return withTenantAuthority(authority, tx =>
    tx.query.branches.findFirst({
      where: (fields, { and, eq }) => and(eq(fields.id, branchId), eq(fields.tenantId, tenantId)),
      columns: { name: true },
    })
  );
}

/** Compose the same reads already admitted by the agent's lead list and CRM dashboard. */
export async function readAgentHomeContacts(args: {
  agentId: string;
  branchId: string;
  authority: TenantAuthority;
}) {
  const { agentId, branchId, authority } = args;
  const { tenantId, principal } = readTenantAuthority(authority);
  if (
    principal?.userId !== agentId ||
    principal.role !== 'agent' ||
    principal.branchId !== branchId
  ) {
    throw new Error('Agent contact read requires matching session authority');
  }

  const actor = {
    actorId: agentId,
    role: principal.role,
    tenantId,
    scope: { agentId, branchId },
  } satisfies CrmActorContext;
  const [crm, leads] = await Promise.all([
    getAgentCrmStatsCore({ actor, authority }),
    withTenantAuthority(authority, tx =>
      getAgentLeadsCore({ tenantId, agentId, branchId }, { db: tx })
    ),
  ]);

  for (const candidate of crm.dueFollowUps) {
    const detail = await getAgentLeadDetailsCore({ actor, authority, leadId: candidate.leadId });
    if (detail.kind === 'not_found') continue;
    const { lead } = detail;
    if (lead.agentId !== agentId || lead.tenantId !== tenantId || lead.branchId !== branchId) {
      throw new Error('Agent contact read returned a lead outside its scope');
    }
    if (lead.stage !== 'won' && lead.stage !== 'lost') {
      return {
        due: { leadId: lead.id, leadName: lead.fullName || lead.companyName },
        hasContacts: true,
      };
    }
  }

  // The enrollment list is authoritative for the existing create form. The CRM dashboard read
  // carries due follow-ups but does not carry the last-note clock for open contacts.
  return {
    due: null,
    hasContacts: leads.length > 0 || crm.newLeadsCount > 0 || crm.contactedLeadsCount > 0,
  };
}
