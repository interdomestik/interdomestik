import { SalesClosedError } from '@interdomestik/database/pilot-switch';
import { MEMBERSHIP_YEAR_EXAMPLES } from '@interdomestik/domain-membership-billing/testing/calendar-examples';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueuedFrom } from '../../../scripts/tests/queued-select-mock';
import {
  createTransactionHarness,
  mocks,
  soldCashAttempt,
  standardSale,
  tableRefs,
  verifiedCashAdmission,
} from './convert.test-support';
import { convertLeadToMember } from './convert';

const operator = {
  purpose: 'session',
  userId: 'verifier-1',
  role: 'staff',
  branchId: 'branch-1',
} as const;
const authority = mintTestTenantAuthority('tenant-1', operator);
const lead = {
  id: 'lead-1',
  tenantId: 'tenant-1',
  branchId: 'branch-1',
  agentId: null,
  firstName: 'Example',
  lastName: 'Member',
  email: 'member@example.test',
  status: 'paid',
  convertedUserId: null,
};
const verifiedCashArgs = { leadId: lead.id, admission: verifiedCashAdmission };

describe('lead conversion admission', () => {
  let harness: ReturnType<typeof createTransactionHarness>;

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.assertNewSalesOpen.mockRejectedValue(new SalesClosedError());
    mocks.selectResults.length = 0;
    mocks.lockedLead.splice(0, mocks.lockedLead.length, {
      status: 'paid',
      convertedUserId: null,
      branchId: lead.branchId,
      agentId: lead.agentId,
    });
    mocks.db.select.mockImplementation(() => ({
      from: createQueuedFrom(vi.fn, mocks.selectResults, mocks.lockedLead),
    }));
    mocks.db.query.memberLeads.findFirst.mockResolvedValue(lead);
    mocks.db.query.leadPaymentAttempts.findFirst.mockResolvedValue(soldCashAttempt);
    mocks.lockLeadCashSaleInTx.mockResolvedValue(standardSale);
    mocks.issueTenantMemberNumber.mockResolvedValue({ memberNumber: 'M-1' });
    mocks.nanoid.mockReturnValue('seed');
    harness = createTransactionHarness();
    mocks.withTenantContext.mockImplementation(async (_context, callback) =>
      callback({ ...harness.tx, select: mocks.db.select, query: mocks.db.query })
    );
  });

  it('stops a new conversion at the locked lead before writing', async () => {
    await expect(
      convertLeadToMember(authority, { leadId: lead.id, admission: { kind: 'check' } })
    ).rejects.toMatchObject({ code: 'CLOSED' });
    expect(mocks.assertNewSalesOpen).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ insert: harness.tx.insert }),
      'tenant-1'
    );
    expect(harness.insertRecords).toEqual([]);
    expect(harness.updateCalls).toEqual([]);
    expect(mocks.issueTenantMemberNumber).not.toHaveBeenCalled();
  });

  it('fulfils verified cash after a stop, scoped to the authority tenant and attempt', async () => {
    await expect(convertLeadToMember(authority, verifiedCashArgs)).resolves.toMatchObject({
      userId: 'usr_seed',
      subscriptionId: 'sub_sale_sale-1',
    });
    expect(mocks.db.query.leadPaymentAttempts.findFirst).toHaveBeenCalledExactlyOnceWith({
      columns: {
        leadId: true,
        method: true,
        status: true,
        verifiedBy: true,
        verifiedAt: true,
        saleId: true,
        amount: true,
        currency: true,
      },
      where: {
        op: 'and',
        clauses: [
          { op: 'eq', left: tableRefs.leadPaymentAttempts.tenantId, right: 'tenant-1' },
          { op: 'eq', left: tableRefs.leadPaymentAttempts.id, right: 'attempt-1' },
        ],
      },
    });
    expect(mocks.assertNewSalesOpen).not.toHaveBeenCalled();
    expect(harness.insertRecords.map(row => row.table)).toEqual([
      tableRefs.user,
      tableRefs.subscriptions,
      tableRefs.membershipCards,
    ]);
    expect(harness.updateCalls.at(-1)?.values).toMatchObject({
      status: 'converted',
      convertedUserId: 'usr_seed',
    });
  });

  describe('the end of the new membership', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    // An authority lives for a limited time, so it is minted at the time of the sale.
    const sellAt = (soldAt: string, args: Parameters<typeof convertLeadToMember>[1]) => {
      vi.setSystemTime(new Date(soldAt));
      return convertLeadToMember(mintTestTenantAuthority('tenant-1', operator), args);
    };
    const storedEnd = () =>
      harness.insertRecords.find(row => row.table === tableRefs.subscriptions)?.values
        .currentPeriodEnd;

    it.each(MEMBERSHIP_YEAR_EXAMPLES)(
      'stores a cash year in whole Skopje days and returns its last day: $name',
      async ({ soldAt, end, lastDay }) => {
        await expect(sellAt(soldAt, verifiedCashArgs)).resolves.toMatchObject({
          lastCoveredDay: lastDay,
        });
        expect(storedEnd()).toEqual(new Date(end));
      }
    );

    it('refuses a provider check even with the sales switch open', async () => {
      mocks.assertNewSalesOpen.mockResolvedValue(undefined);
      await expect(
        sellAt('2027-09-01T09:00:00.000Z', { leadId: lead.id, admission: { kind: 'check' } })
      ).rejects.toThrow('Lead payment is not verified');
      expect(storedEnd()).toBeUndefined();
      expect(harness.insertRecords).toEqual([]);
      expect(harness.updateCalls).toEqual([]);
    });
  });

  it.each([
    ['another lead', { ...soldCashAttempt, leadId: 'different-lead' }],
    ['pending status', { ...soldCashAttempt, status: 'pending' }],
    ['card payment', { ...soldCashAttempt, method: 'card' }],
    ['missing verifier', { ...soldCashAttempt, verifiedBy: null }],
    ['missing verification time', { ...soldCashAttempt, verifiedAt: null }],
    ['missing attempt', undefined],
  ])('refuses cash evidence with %s before any write', async (_reason, attempt) => {
    mocks.db.query.leadPaymentAttempts.findFirst.mockResolvedValueOnce(attempt);

    await expect(convertLeadToMember(authority, verifiedCashArgs)).rejects.toThrow(
      'Lead payment is not verified'
    );
    expect(harness.insertRecords).toEqual([]);
    expect(harness.updateCalls).toEqual([]);
    expect(mocks.issueTenantMemberNumber).not.toHaveBeenCalled();
  });

  it('takes plan and tier from the linked sale', async () => {
    const attempt = {
      ...soldCashAttempt,
      saleId: 'basic-sale',
      amount: 61500,
      currency: 'MKD',
    };
    mocks.db.query.leadPaymentAttempts.findFirst.mockResolvedValueOnce(attempt);
    mocks.lockLeadCashSaleInTx.mockResolvedValueOnce({
      id: attempt.saleId,
      planId: 'tenant-basic-plan',
      tier: 'basic',
    });

    await expect(convertLeadToMember(authority, verifiedCashArgs)).resolves.toMatchObject({
      subscriptionId: 'sub_sale_basic-sale',
    });
    expect(mocks.lockLeadCashSaleInTx).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      'tenant-1',
      attempt
    );
    expect(
      harness.insertRecords.find(row => row.table === tableRefs.subscriptions)?.values
    ).toMatchObject({ planId: 'basic', planKey: 'tenant-basic-plan' });
  });

  it.each([
    ['no sale', null],
    ['no eligible sale', 'missing-or-invalid'],
  ])('refuses a verified attempt with %s and creates nothing', async (_reason, saleId) => {
    mocks.db.query.leadPaymentAttempts.findFirst.mockResolvedValueOnce({
      ...soldCashAttempt,
      saleId,
    });
    mocks.lockLeadCashSaleInTx.mockResolvedValueOnce(undefined);
    await expect(convertLeadToMember(authority, verifiedCashArgs)).rejects.toThrow(
      'Lead payment is not verified'
    );
    expect(harness.insertRecords).toEqual([]);
    expect(harness.updateCalls).toEqual([]);
  });

  it('creates nothing when converted is only a status label', async () => {
    mocks.db.query.memberLeads.findFirst.mockResolvedValueOnce({ ...lead, status: 'converted' });
    await expect(convertLeadToMember(authority, verifiedCashArgs)).resolves.toBeNull();
    expect(harness.insertRecords).toEqual([]);
    expect(mocks.issueTenantMemberNumber).not.toHaveBeenCalled();
  });

  it('refuses cash conversion when the locked lead has not been paid', async () => {
    mocks.lockedLead.splice(0, 1, { ...lead, status: 'payment_pending' });

    await expect(convertLeadToMember(authority, verifiedCashArgs)).rejects.toThrow(
      'Lead payment is not verified'
    );
    expect(mocks.db.query.leadPaymentAttempts.findFirst).not.toHaveBeenCalled();
    expect(harness.insertRecords).toEqual([]);
    expect(harness.updateCalls).toEqual([]);
  });
});
