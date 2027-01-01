import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  and: vi.fn((...args: unknown[]) => ({ op: 'and', args })),
  assertNewSalesOpen: vi.fn(),
  recordOnlySaleInTx: vi.fn(),
  existing: vi.fn(),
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

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantContext,
}));

vi.mock('@interdomestik/domain-membership-billing/payment-port/compose', async original => ({
  ...(await original<
    typeof import('@interdomestik/domain-membership-billing/payment-port/compose')
  >()),
  recordOnlySaleInTx: mocks.recordOnlySaleInTx,
}));

vi.mock('@interdomestik/database/tenant-security', () => ({
  withTenant: (tenantId: string, column: string, condition: unknown) =>
    mocks.and(mocks.eq(column, tenantId), condition),
}));

vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: mocks.assertNewSalesOpen,
}));

vi.mock('@interdomestik/database/schema', async original => ({
  ...(await original<typeof import('@interdomestik/database/schema')>()),
  auditLog: { id: 'audit_log.id' },
  leadPaymentAttempts: {
    id: 'attempt.id',
    tenantId: 'attempt.tenantId',
    saleId: 'attempt.saleId',
    leadId: 'attempt.leadId',
    status: 'attempt.status',
  },
  memberLeads: {
    id: 'member_leads.id',
    tenantId: 'member_leads.tenant_id',
    agentId: 'member_leads.agent_id',
    branchId: 'member_leads.branch_id',
    status: 'member_leads.status',
  },
}));

vi.mock('drizzle-orm', async original => ({
  ...(await original<typeof import('drizzle-orm')>()),
  and: mocks.and,
  eq: mocks.eq,
  ne: mocks.ne,
  notInArray: (left: unknown, right: unknown) => ({ op: 'notIn', left, right }),
}));

vi.mock('nanoid', () => ({
  nanoid: mocks.nanoid,
}));

import { startPayment } from './payment';
import { leadPaymentAttempts } from '@interdomestik/database/schema';
import { SalesClosedError } from '@interdomestik/database/pilot-switch';

function installTransactionHarness(updatedRows: Array<{ id: string }> = [{ id: 'lead-1' }]) {
  const tx = {
    insert: mocks.insert,
    query: { memberLeads: { findFirst: mocks.findLead } },
    update: mocks.update,
    select: () => ({ from: () => ({ where: mocks.existing }) }),
  };
  mocks.update.mockReturnValue({ set: mocks.set });
  mocks.set.mockReturnValue({ where: mocks.where });
  mocks.where.mockReturnValue({ returning: mocks.returning });
  mocks.returning.mockResolvedValue(updatedRows);
  mocks.insert.mockImplementation(table => ({
    values: table === leadPaymentAttempts ? mocks.insertValues : mocks.auditValues,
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

const macedonian = {
  id: 'sale-1',
  governingLaw: 'MK',
  listPriceMinor: 15_000n,
  priceCurrency: 'EUR',
  amountMkdMinor: 922_500n,
  rateQuote: 'MKD',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.findLead.mockResolvedValue({
    id: 'lead-1',
    status: 'new',
  });
  mocks.nanoid.mockReturnValue('attempt-1');
  mocks.existing.mockResolvedValue([]);
  mocks.recordOnlySaleInTx.mockResolvedValue({
    ok: true,
    sale: macedonian,
  });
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
    leadId: 'lead-1',
    planVersionId: 'version-1',
    termsVersion: 'terms-1',
    rateId: 'rate-1',
    amountMkdMinor: 922500n,
    collectionCurrency: 'MKD',
    channel: 'cash',
    operationKey: 'purchase-1',
  } as const;

  it('carries optional agent and branch scope through payment validation and status update', async () => {
    const tx = installTransactionHarness();
    await expect(startPayment(context, cash)).resolves.toEqual({
      ok: true,
      attemptId: 'pay_attempt_attempt-1',
      method: 'cash',
      status: 'pending',
    });

    const scopedWhere = {
      op: 'and',
      args: [
        { op: 'eq', left: 'member_leads.tenant_id', right: 'tenant-1' },
        {
          op: 'and',
          args: [
            { op: 'eq', left: 'member_leads.id', right: 'lead-1' },
            { op: 'eq', left: 'member_leads.agent_id', right: 'agent-1' },
            { op: 'eq', left: 'member_leads.branch_id', right: 'branch-1' },
          ],
        },
      ],
    };
    expect(mocks.withTenantContext).toHaveBeenCalledExactlyOnceWith(
      authority,
      expect.any(Function)
    );
    const { leadId, collectionCurrency: _, ...offer } = cash;
    expect(mocks.recordOnlySaleInTx).toHaveBeenCalledExactlyOnceWith(
      tx,
      authority,
      { ...offer, buyer: { leadId } },
      { id: 'agent-1', tenantId: 'tenant-1', branchId: 'branch-1' }
    );
    expect(mocks.findLead).toHaveBeenCalledWith({ where: scopedWhere, columns: { status: true } });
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
        saleId: 'sale-1',
        amount: 922500,
        currency: 'MKD',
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
  ])('refuses %s before opening the transaction', async (_label, refused) => {
    await expect(startPayment(refused, cash)).rejects.toThrow('authorized agent session');
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('returns the existing linked attempt without another lead, attempt or audit write', async () => {
    mocks.existing.mockResolvedValueOnce([
      { id: 'first-attempt', status: 'pending', amount: 922_500, currency: 'MKD' },
    ]);
    await expect(startPayment(context, cash)).resolves.toEqual({
      ok: true,
      attemptId: 'first-attempt',
      method: 'cash',
      status: 'pending',
    });
    expect(mocks.update).not.toHaveBeenCalled();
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
      startPayment({ authority: cardAuthority }, { ...cash, channel: 'card' })
    ).rejects.toThrow();
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
    expect(mocks.auditValues).not.toHaveBeenCalled();
  });

  it('refuses a closed sale before updating a lead or writing an attempt', async () => {
    const err = new SalesClosedError();
    mocks.assertNewSalesOpen.mockRejectedValueOnce(err);

    await expect(startPayment(context, cash)).rejects.toBe(err);
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
  });

  it('records a switch read failure and refuses the sale before any write', async () => {
    const err = new Error('settings unavailable');
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.assertNewSalesOpen.mockRejectedValueOnce(err);

    try {
      await expect(startPayment(context, cash)).rejects.toMatchObject({ code: 'CLOSED' });
      expect(log).toHaveBeenCalledExactlyOnceWith('Lead sales switch read failed', err);
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.insert).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });

  it('does not insert a payment attempt when the scoped status update no longer matches', async () => {
    installTransactionHarness([]);

    await expect(startPayment(context, cash)).rejects.toThrow(/lead not found/i);

    expect(mocks.insertValues).not.toHaveBeenCalled();
  });

  it('refuses a payment on a verified lead and inserts no attempt', async () => {
    installTransactionHarness();
    mocks.findLead.mockResolvedValue({ id: 'lead-1', status: 'paid' });

    await expect(startPayment(context, cash)).rejects.toThrow(/already verified/i);

    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insertValues).not.toHaveBeenCalled();
  });
});
