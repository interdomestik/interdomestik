import { withTenantContext } from '@interdomestik/database';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getGlobalCommissionSummaryCore } from './admin/summary';
import { getMyCommissionSummaryCore } from './summary';

const hoisted = vi.hoisted(() => ({
  queryChain: {
    from: vi.fn().mockReturnThis(),
    where: vi.fn().mockReturnThis(),
    groupBy: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock('@interdomestik/database', () => {
  const db = {
    select: vi.fn(() => hoisted.queryChain),
  };
  return {
    db,
    withTenantContext: vi.fn(async (_ctx: unknown, cb: (tx: any) => unknown) => cb(db)),
  };
});

vi.mock('@interdomestik/database/schema', () => ({
  agentCommissions: {
    agentId: 'agentCommissions.agentId',
    amount: 'agentCommissions.amount',
    currency: 'agentCommissions.currency',
    status: 'agentCommissions.status',
    tenantId: 'agentCommissions.tenantId',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: vi.fn((...clauses) => ({ op: 'and', clauses })),
  eq: vi.fn((left, right) => ({ op: 'eq', left, right })),
  sql: vi.fn(() => 'sql'),
}));

describe('getMyCommissionSummaryCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.queryChain.from.mockReturnThis();
    hoisted.queryChain.where.mockReturnThis();
    hoisted.queryChain.groupBy.mockResolvedValue([]);
  });

  it('scopes agent commission summaries to the session tenant and agent', async () => {
    const authority = mintTestTenantAuthority('tenant-1');
    await getMyCommissionSummaryCore({
      authority,
      session: {
        user: { id: 'agent-1', role: 'agent', email: 'agent@example.com', tenantId: 'tenant-1' },
      } as any,
    });

    expect(withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(hoisted.queryChain.where).toHaveBeenCalledWith({
      op: 'and',
      clauses: [
        { op: 'eq', left: 'agentCommissions.agentId', right: 'agent-1' },
        { op: 'eq', left: 'agentCommissions.tenantId', right: 'tenant-1' },
      ],
    });
  });

  it('groups by currency and status without mixing balances or including void rows', async () => {
    hoisted.queryChain.groupBy.mockResolvedValueOnce([
      { currency: 'EUR', status: 'paid', total: '140', count: '2' },
      { currency: 'EUR', status: 'approved', total: '40', count: '1' },
      { currency: 'MKD', status: 'approved', total: '200', count: '1' },
      { currency: 'MKD', status: 'pending', total: '99', count: '3' },
      { currency: 'EUR', status: 'void', total: '500', count: '1' },
      { currency: 'USD', status: 'void', total: '500', count: '1' },
    ]);
    const result = await getMyCommissionSummaryCore({
      authority: mintTestTenantAuthority('tenant-1'),
      session: { user: { id: 'agent-1', role: 'agent', email: 'agent@example.test' } },
    });

    expect(hoisted.queryChain.groupBy).toHaveBeenCalledWith(
      'agentCommissions.currency',
      'agentCommissions.status'
    );
    expect(result).toEqual({
      success: true,
      data: [
        {
          currency: 'EUR',
          totalPaid: 140,
          totalApproved: 40,
          totalPending: 0,
          paidCount: 2,
          approvedCount: 1,
          pendingCount: 0,
        },
        {
          currency: 'MKD',
          totalPaid: 0,
          totalApproved: 200,
          totalPending: 99,
          paidCount: 0,
          approvedCount: 1,
          pendingCount: 3,
        },
      ],
    });
  });

  it('refuses a member before opening a tenant transaction', async () => {
    const result = await getMyCommissionSummaryCore({
      authority: mintTestTenantAuthority('tenant-1'),
      session: { user: { id: 'member-1', role: 'member', email: 'member@example.test' } },
    });

    expect(result.success).toBe(false);
    expect(withTenantContext).not.toHaveBeenCalled();
  });
});

describe('getGlobalCommissionSummaryCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.queryChain.from.mockReturnThis();
    hoisted.queryChain.where.mockReturnThis();
    hoisted.queryChain.groupBy.mockResolvedValue([]);
  });

  it('scopes admin commission summaries to the session tenant', async () => {
    const authority = mintTestTenantAuthority('tenant-1');
    await getGlobalCommissionSummaryCore({
      authority,
      session: {
        user: { id: 'admin-1', role: 'admin', email: 'admin@example.com', tenantId: 'tenant-1' },
      },
    });

    expect(withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(hoisted.queryChain.where).toHaveBeenCalledWith({
      op: 'eq',
      left: 'agentCommissions.tenantId',
      right: 'tenant-1',
    });
  });
});
