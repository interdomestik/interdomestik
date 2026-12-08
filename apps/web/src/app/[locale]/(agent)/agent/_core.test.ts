import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@interdomestik/database/schema', () => ({
  agentCommissions: {
    tenantId: 'agentCommissions.tenantId',
    agentId: 'agentCommissions.agentId',
    status: 'agentCommissions.status',
    amount: 'agentCommissions.amount',
  },
  crmDeals: {
    tenantId: 'crmDeals.tenantId',
    agentId: 'crmDeals.agentId',
    stage: 'crmDeals.stage',
  },
  crmLeads: {
    tenantId: 'crmLeads.tenantId',
    agentId: 'crmLeads.agentId',
    stage: 'crmLeads.stage',
  },
  subscriptions: {
    tenantId: 'subscriptions.tenantId',
    referredByAgentId: 'subscriptions.referredByAgentId',
  },
}));
vi.mock('drizzle-orm', () => ({
  and: vi.fn((...args: unknown[]) => ({ and: args })),
  count: vi.fn(() => ({ kind: 'count' })),
  eq: vi.fn((a: unknown, b: unknown) => ({ eq: [a, b] })),
  sql: (strings: TemplateStringsArray, ...values: unknown[]) => ({ sql: { strings, values } }),
}));
import {
  agentCommissions,
  crmDeals,
  crmLeads,
  subscriptions,
} from '@interdomestik/database/schema';
import { getAgentDashboardV2StatsCore, type AgentDashboardServices } from './_core';

describe('agent dashboard core', () => {
  const mockDb = {
    select: vi.fn().mockReturnThis(),
    from: vi.fn().mockReturnThis(),
    where: vi.fn(),
  };

  const services: AgentDashboardServices = { db: mockDb as never };

  const expectWhereCall = (index: number, clauses: unknown[]) => {
    expect(mockDb.where.mock.calls[index]?.[0]).toEqual({ and: clauses });
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockDb.select.mockReturnThis();
    mockDb.from.mockReturnThis();
  });

  describe('getAgentDashboardV2StatsCore', () => {
    it('maps v2 KPI aggregates to numeric DTO fields', async () => {
      mockDb.where
        .mockResolvedValueOnce([{ count: '4' }])
        .mockResolvedValueOnce([{ count: '6' }])
        .mockResolvedValueOnce([{ count: '2' }])
        .mockResolvedValueOnce([{ total: '42.75' }])
        .mockResolvedValueOnce([{ count: '9' }]);

      const stats = await getAgentDashboardV2StatsCore(
        { agentId: 'agent-1', tenantId: 'tenant-1' },
        services
      );

      expect(stats).toEqual({
        newLeads: 4,
        contactedLeads: 6,
        wonDeals: 2,
        totalPaidCommission: 42.75,
        clientCount: 9,
      });
      expect(typeof stats.newLeads).toBe('number');
      expect(typeof stats.contactedLeads).toBe('number');
      expect(typeof stats.wonDeals).toBe('number');
      expect(typeof stats.totalPaidCommission).toBe('number');
      expect(typeof stats.clientCount).toBe('number');
    });

    it('filters every tenant-bearing v2 KPI read by tenant and agent or referrer', async () => {
      mockDb.where
        .mockResolvedValueOnce([{ count: 1 }])
        .mockResolvedValueOnce([{ count: 2 }])
        .mockResolvedValueOnce([{ count: 3 }])
        .mockResolvedValueOnce([{ total: '4.50' }])
        .mockResolvedValueOnce([{ count: 5 }]);

      await getAgentDashboardV2StatsCore({ agentId: 'agent-1', tenantId: 'tenant-1' }, services);

      expect(mockDb.from.mock.calls).toEqual([
        [crmLeads],
        [crmLeads],
        [crmDeals],
        [agentCommissions],
        [subscriptions],
      ]);

      expectWhereCall(0, [
        { eq: ['crmLeads.tenantId', 'tenant-1'] },
        { eq: ['crmLeads.agentId', 'agent-1'] },
        { eq: ['crmLeads.stage', 'new'] },
      ]);
      expectWhereCall(1, [
        { eq: ['crmLeads.tenantId', 'tenant-1'] },
        { eq: ['crmLeads.agentId', 'agent-1'] },
        { eq: ['crmLeads.stage', 'contacted'] },
      ]);
      expectWhereCall(2, [
        { eq: ['crmDeals.tenantId', 'tenant-1'] },
        { eq: ['crmDeals.agentId', 'agent-1'] },
        { eq: ['crmDeals.stage', 'closed_won'] },
      ]);
      expectWhereCall(3, [
        { eq: ['agentCommissions.tenantId', 'tenant-1'] },
        { eq: ['agentCommissions.agentId', 'agent-1'] },
        { eq: ['agentCommissions.status', 'paid'] },
      ]);
      expectWhereCall(4, [
        { eq: ['subscriptions.tenantId', 'tenant-1'] },
        { eq: ['subscriptions.referredByAgentId', 'agent-1'] },
      ]);
    });
  });
});
