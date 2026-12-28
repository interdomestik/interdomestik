import type * as DatabaseModule from '@interdomestik/database';
import { memberLeads } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { and, count, eq, isNull } from 'drizzle-orm';

type DatabaseClient = typeof DatabaseModule.db | DatabaseModule.TenantTransaction;
type MemberLeadRow = Awaited<
  ReturnType<DatabaseClient['query']['memberLeads']['findMany']>
>[number];

type LeadScope = { tenantId: string; agentId: string; branchId: string };
type AgentPaymentQueueContext = {
  session: { user: { id: string; role?: string | null; branchId?: string | null } };
  authority: TenantAuthority;
};

export interface AgentLeadsServices {
  db: DatabaseClient;
}

function ownLeadConditions(leads: typeof memberLeads, scope: LeadScope, equals: typeof eq) {
  return [
    equals(leads.tenantId, scope.tenantId),
    equals(leads.agentId, scope.agentId),
    equals(leads.branchId, scope.branchId),
  ];
}

function pendingPaymentWhere({ tenantId, agentId, branchId }: LeadScope) {
  return and(
    eq(memberLeads.tenantId, tenantId),
    eq(memberLeads.agentId, agentId),
    eq(memberLeads.branchId, branchId),
    eq(memberLeads.status, 'payment_pending'),
    isNull(memberLeads.convertedUserId)
  );
}

/** Fetches leads for the signed-in agent within their tenant and branch. */
export async function getAgentLeadsCore(
  scope: LeadScope,
  { db }: AgentLeadsServices,
  paymentPending = false
): Promise<MemberLeadRow[]> {
  return db.query.memberLeads.findMany({
    where: paymentPending
      ? pendingPaymentWhere(scope)
      : (leads, operators) => operators.and(...ownLeadConditions(leads, scope, operators.eq)),
    orderBy: (leads, { desc }) => [desc(leads.createdAt)],
    // Only the branch name reaches the client (the page shows it), not the branch row.
    with: {
      branch: { columns: { name: true } },
    },
  });
}

function paymentQueueAgent({ session, authority }: AgentPaymentQueueContext) {
  const { id, role, branchId } = session.user;
  const { principal } = readTenantAuthority(authority);
  if (
    role !== 'agent' ||
    !branchId?.trim() ||
    principal?.role !== 'agent' ||
    principal.userId !== id ||
    principal.branchId !== branchId
  ) {
    throw new Error('Agent payment queue requires matching session authority');
  }
  return { agentId: id, branchId };
}

export async function getAgentPendingLeads(context: AgentPaymentQueueContext) {
  const agent = paymentQueueAgent(context);
  return withTenantAuthority(context.authority, db => {
    const { tenantId } = readTenantAuthority(context.authority);
    return getAgentLeadsCore({ tenantId, ...agent }, { db }, true);
  });
}

export async function getAgentPendingLeadCount(context: AgentPaymentQueueContext) {
  const agent = paymentQueueAgent(context);
  return withTenantAuthority(context.authority, async tx => {
    const { tenantId } = readTenantAuthority(context.authority);
    const [row] = await tx
      .select({ total: count() })
      .from(memberLeads)
      .where(pendingPaymentWhere({ tenantId, ...agent }));
    return row.total;
  });
}
