import { readAgentHomeCrmContact } from '@/adapters/crm/agent-home-contact-repository';
import { getAgentLeadsCore } from '@/app/[locale]/(agent)/agent/leads/_core';
export { getAgentPendingLeadCount } from '@/app/[locale]/(agent)/agent/leads/_core';
import { getAgentMemberCount } from '@interdomestik/domain-agent';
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

/** Read the CRM choice and the enrollment list under the agent's existing scope. */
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

  const crm = await readAgentHomeCrmContact(authority);
  if (crm) {
    if (crm.agentId !== agentId || crm.tenantId !== tenantId || crm.branchId !== branchId) {
      throw new Error('Agent contact read returned a lead outside its scope');
    }
    return {
      contact: { kind: 'crm' as const, leadId: crm.leadId, name: crm.fullName || crm.companyName },
      hasContacts: true,
    };
  }

  const leads = await withTenantAuthority(authority, tx =>
    getAgentLeadsCore({ tenantId, agentId, branchId }, { db: tx })
  );
  const lead = leads.find(
    ({ status }) => status === 'new' || status === 'contacted' || status === 'payment_pending'
  );
  return {
    contact: lead
      ? { kind: 'enrollment' as const, leadId: lead.id, name: `${lead.firstName} ${lead.lastName}` }
      : null,
    hasContacts: leads.length > 0,
  };
}
