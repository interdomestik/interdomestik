import { agentCommissions } from '@interdomestik/database/schema';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { and, eq, sql } from 'drizzle-orm';

import type { ActionResult, AgentCommissionCurrencySummary, CommissionSession } from './types';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

/** Get commission summary for current agent */
export async function getMyCommissionSummaryCore(params: {
  session: CommissionSession | null;
  authority: TenantAuthority | null;
}): Promise<ActionResult<AgentCommissionCurrencySummary[]>> {
  const { session, authority } = params;

  if (!session?.user) return { success: false, error: 'Unauthorized' };
  if (!['agent', 'staff', 'admin'].includes(session.user.role)) {
    return { success: false, error: 'Access denied' };
  }
  if (!authority) return { success: false, error: 'Unauthorized' };

  try {
    const { tenantId } = readTenantAuthority(authority);

    const rows = await withTenantAuthority(authority, tx =>
      tx
        .select({
          currency: agentCommissions.currency,
          status: agentCommissions.status,
          total: sql<string>`SUM(${agentCommissions.amount})`,
          count: sql<number>`COUNT(*)`,
        })
        .from(agentCommissions)
        .where(
          and(
            eq(agentCommissions.agentId, session.user.id),
            eq(agentCommissions.tenantId, tenantId)
          )
        )
        .groupBy(agentCommissions.currency, agentCommissions.status)
    );

    const summaries = new Map<string, AgentCommissionCurrencySummary>();
    for (const row of rows) {
      if (row.status === 'void') continue;
      const summary = summaries.get(row.currency) ?? {
        currency: row.currency,
        totalPending: 0,
        totalApproved: 0,
        totalPaid: 0,
        pendingCount: 0,
        approvedCount: 0,
        paidCount: 0,
      };
      summaries.set(row.currency, summary);
      const amount = Number.parseFloat(row.total || '0');
      const count = Number(row.count);
      if (row.status === 'pending') {
        summary.totalPending = amount;
        summary.pendingCount = count;
      } else if (row.status === 'approved') {
        summary.totalApproved = amount;
        summary.approvedCount = count;
      } else if (row.status === 'paid') {
        summary.totalPaid = amount;
        summary.paidCount = count;
      }
    }

    return {
      success: true,
      data: [...summaries.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    };
  } catch (error) {
    console.error('Error fetching commission summary:', error);
    return { success: false, error: 'Failed to fetch summary' };
  }
}
