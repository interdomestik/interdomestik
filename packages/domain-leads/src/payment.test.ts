import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  and: vi.fn((...args: unknown[]) => ({ op: 'and', args })),
  assertNewSalesOpen: vi.fn(),
  auditReturning: vi.fn(),
  auditValues: vi.fn(),
  eq: vi.fn((left: unknown, right: unknown) => ({ op: 'eq', left, right })),
  findLead: vi.fn(),
  insert: vi.fn(),
  insertValues: vi.fn(),
  nanoid: vi.fn(),
  ne: vi.fn((left: unknown, right: unknown) => ({ op: 'ne', left, right })),
  returning: vi.fn(),
  set: vi.fn(),
  update: vi.fn(),
  where: vi.fn(),
  withTenantContext: vi.fn(),
}));

vi.mock('@interdomestik/database', () => ({
  withTenantContext: mocks.withTenantContext,
}));

vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: mocks.assertNewSalesOpen,
}));

vi.mock('@interdomestik/database/schema', () => ({
  auditLog: { id: 'audit_log.id' },
  leadPaymentAttempts: 'lead_payment_attempts',
  memberLeads: {
    id: 'member_leads.id',
    tenantId: 'member_leads.tenant_id',
    agentId: 'member_leads.agent_id',
    branchId: 'member_leads.branch_id',
    status: 'member_leads.status',
  },
}));

vi.mock('drizzle-orm', () => ({
  and: mocks.and,
  eq: mocks.eq,
  ne: mocks.ne,
  notInArray: (left: unknown, right: unknown) => ({ op: 'notIn', left, right }),
}));

vi.mock('nanoid', () => ({
  nanoid: mocks.nanoid,
}));

import { startPayment } from './payment';
import { SalesClosedError } from '@interdomestik/database/pilot-switch';

function installTransactionHarness(updatedRows: Array<{ id: string }> = [{ id: 'lead-1' }]) {
  const tx = {
    insert: mocks.insert,
    query: { memberLeads: { findFirst: mocks.findLead } },
    update: mocks.update,
  };
  mocks.update.mockReturnValue({ set: mocks.set });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.where.mockReturnValue({ returning: mocks.returning });
  mocks.returning.mockResolvedValue(updatedRows);
  mocks.insert.mockImplementation(table => ({
    values: table === 'lead_payment_attempts' ? mocks.insertValues : mocks.auditValues,
  }));
  mocks.insertValues.mockResolvedValue(undefined);
  mocks.auditValues.mockReturnValue({ returning: mocks.auditReturning });
  mocks.auditReturning.mockResolvedValue([
    { id: 'lead.cash_attempt_created:pay_attempt_attempt-1' },
  ]);
  mocks.withTenantContext.mockImplementation(
    async (_context: unknown, callback: (txArg: typeof tx) => Promise<unknown>) => callback(tx)
  );
  return tx;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findLead.mockResolvedValue({
    id: 'lead-1',
    status: 'new',
  });
  mocks.nanoid.mockReturnValue('attempt-1');
  installTransactionHarness();
});

describe('startPayment', () => {
  const authority = mintTestTenantAuthority('tenant-1', {
    userId: 'agent-1',
    role: 'agent',
    branchId: 'branch-1',
    purpose: 'session',
  });
  const context = { authority, agentId: 'agent-1', branchId: 'branch-1' };
  const cash = {
    amountCents: 15000,
    leadId: 'lead-1',
    method: 'cash',
    priceId: 'default_membership',
  } as const;

  it('carries optional agent and branch scope through payment validation and status update', async () => {
    const tx = installTransactionHarness();
    await expect(
      startPayment(
        {
          agentId: 'agent-1',
          branchId: 'branch-1',
          authority,
        },
        {
          amountCents: 15000,
          leadId: 'lead-1',
          method: 'cash',
          priceId: 'default_membership',
        }
      )
    ).resolves.toEqual({
      attemptId: 'pay_attempt_attempt-1',
      method: 'cash',
      status: 'pending',
    });

    const scopedWhere = {
      op: 'and',
      args: [
        { op: 'eq', left: 'member_leads.id', right: 'lead-1' },
        { op: 'eq', left: 'member_leads.tenant_id', right: 'tenant-1' },
        { op: 'eq', left: 'member_leads.agent_id', right: 'agent-1' },
        { op: 'eq', left: 'member_leads.branch_id', right: 'branch-1' },
      ],
    };
    expect(mocks.withTenantContext).toHaveBeenCalledTimes(2);
    for (const call of mocks.withTenantContext.mock.calls) {
      expect(call[0]).toBe(authority);
    }
    expect(mocks.findLead).toHaveBeenCalledWith({ where: scopedWhere });
    expect(mocks.assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(tx, 'tenant-1');
    expect(mocks.assertNewSalesOpen).toHaveBeenCalledBefore(mocks.update);
    expect(mocks.where).toHaveBeenCalledWith({
      op: 'and',
      args: [
        scopedWhere,
        { op: 'notIn', left: 'member_leads.status', right: ['converted', 'paid'] },
      ],
    });
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        leadId: 'lead-1',
        tenantId: 'tenant-1',
      })
    );
    expect(mocks.auditValues).toHaveBeenCalledExactlyOnceWith({
      id: 'lead.cash_attempt_created:pay_attempt_attempt-1',
      tenantId: 'tenant-1',
      actorId: 'agent-1',
      actorRole: 'agent',
      action: 'lead.cash_attempt_created',
      entityType: 'payment_attempt',
      entityId: 'pay_attempt_attempt-1',
    });
    expect(mocks.insertValues).toHaveBeenCalledBefore(mocks.auditValues);
  });

  it.each([
    ['another agent', { ...context, agentId: 'agent-2' }],
    ['another branch', { ...context, branchId: 'branch-2' }],
    ['a missing agent scope', { authority }],
    ['a non-session authority', { ...context, authority: mintTestTenantAuthority('tenant-1') }],
  ])('refuses %s before either transaction', async (_label, refused) => {
    await expect(startPayment(refused, cash)).rejects.toThrow('authorized agent session');
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('fails the transaction if no matching audit row is returned', async () => {
    mocks.auditReturning.mockResolvedValueOnce([]);

    await expect(startPayment(context, cash)).rejects.toThrow('audit was not recorded');
    expect(mocks.insertValues).toHaveBeenCalledTimes(1);
    expect(mocks.auditValues).toHaveBeenCalledTimes(1);
  });

  it('refuses card before opening a transaction or writing an attempt', async () => {
    const cardAuthority = mintTestTenantAuthority('tenant-1');
    await expect(
      startPayment({ authority: cardAuthority }, { ...cash, method: 'card' })
    ).rejects.toThrow();
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
    expect(mocks.auditValues).not.toHaveBeenCalled();
  });

  it('refuses a closed sale before updating a lead or writing an attempt', async () => {
    const err = new SalesClosedError();
    mocks.assertNewSalesOpen.mockRejectedValueOnce(err);

    await expect(
      startPayment(context, {
        amountCents: 15000,
        leadId: 'lead-1',
        method: 'cash',
        priceId: 'default_membership',
      })
    ).rejects.toBe(err);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('records a switch read failure and refuses the sale before any write', async () => {
    const err = new Error('settings unavailable');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.assertNewSalesOpen.mockRejectedValueOnce(err);

    try {
      await expect(
        startPayment(context, {
          amountCents: 15000,
          leadId: 'lead-1',
          method: 'cash',
          priceId: 'default_membership',
        })
      ).rejects.toMatchObject({ code: 'CLOSED' });
      expect(log).toHaveBeenCalledExactlyOnceWith('Lead sales switch read failed', err);
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.insert).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('does not insert a payment attempt when the scoped status update no longer matches', async () => {
    installTransactionHarness([]);

    await expect(
      startPayment(
        {
          agentId: 'agent-1',
          branchId: 'branch-1',
          authority,
        },
        {
          amountCents: 15000,
          leadId: 'lead-1',
          method: 'cash',
          priceId: 'default_membership',
        }
      )
    ).rejects.toThrow(/lead not found/i);

    expect(mocks.insertValues).not.toHaveBeenCalled();
  });

  it('refuses a payment on a verified lead and inserts no attempt', async () => {
    installTransactionHarness();
    mocks.findLead.mockResolvedValue({ id: 'lead-1', status: 'paid' });

    await expect(
      startPayment(context, {
        amountCents: 15000,
        leadId: 'lead-1',
        method: 'cash',
        priceId: 'default_membership',
      })
    ).rejects.toThrow(/already verified/i);

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });
});
