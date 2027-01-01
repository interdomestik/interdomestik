import { convertLeadToClient, updateLeadStatus } from '@/features/agent/leads/actions';
import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { auditLog, leadPaymentAttempts, memberLeads } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startPaymentAction } from './payment';
import { updateLeadStatusAction } from './update';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  recordOnlySaleInTx: vi.fn(),
  transaction: vi.fn(),
  audit: vi.fn(),
  revalidate: vi.fn(),
  findLead: vi.fn(),
  lockSwitch: vi.fn(),
  update: vi.fn(),
  updateValues: vi.fn(),
  insert: vi.fn(),
  insertValues: vi.fn(),
  auditInsertValues: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transaction,
}));
vi.mock('@interdomestik/domain-membership-billing/payment-port-compose', async original => ({
  ...(await original<
    typeof import('@interdomestik/domain-membership-billing/payment-port-compose')
  >()),
  recordOnlySaleInTx: mocks.recordOnlySaleInTx,
}));
vi.mock('next/cache', () => ({ revalidatePath: mocks.revalidate }));
vi.mock('next-intl/server', () => ({
  getTranslations: async (namespace: string) => (key: string) => `${namespace}.${key}`,
}));

const agent = { id: 'agent-a', tenantId: 'tenant-a', branchId: 'branch-a', role: 'agent' };
function agentSession() {
  return {
    ...authorizedSession(agent),
    authority: mintTestTenantAuthority(agent.tenantId, {
      userId: agent.id,
      role: agent.role,
      branchId: agent.branchId,
      purpose: 'session',
    }),
  };
}
const payment = {
  leadId: 'lead-a',
  channel: 'cash',
  planVersionId: 'version-1',
  termsVersion: 'v1',
  rateId: 'rate-1',
  amountMkdMinor: 922500n,
  collectionCurrency: 'EUR',
  operationKey: 'key-1',
};
const saleActions = [
  {
    name: 'startPaymentAction',
    call: () => startPaymentAction(payment),
    status: 'payment_pending',
    revalidates: false,
  },
  {
    name: 'updateLeadStatusAction for conversion',
    call: () => updateLeadStatusAction({ leadId: payment.leadId, status: 'converted' }),
    status: 'converted',
    revalidates: false,
  },
  {
    name: 'agent updateLeadStatus for conversion',
    call: () => updateLeadStatus(payment.leadId, 'converted'),
    status: 'converted',
    revalidates: true,
  },
  {
    name: 'convertLeadToClient',
    call: () => convertLeadToClient(payment.leadId),
    status: 'converted',
    revalidates: true,
  },
] as const;

const statusOnlyPaymentActions = [
  {
    name: 'updateLeadStatusAction',
    call: () => updateLeadStatusAction({ leadId: payment.leadId, status: 'payment_pending' }),
  },
  {
    name: 'agent updateLeadStatus',
    call: () => updateLeadStatus(payment.leadId, 'payment_pending'),
  },
];

describe('member lead sales actions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(agentSession());
    mocks.audit.mockResolvedValue({ ok: true });
    mocks.findLead.mockResolvedValue({ id: payment.leadId, status: 'contacted', notes: null });
    mocks.lockSwitch.mockResolvedValue([{ value: { enabled: false, revision: 1 } }]);
    mocks.recordOnlySaleInTx.mockResolvedValue({
      ok: true,
      sale: {
        id: 'sale-a',
        governingLaw: 'XK',
        listPriceMinor: 15000n,
        priceCurrency: 'EUR',
        amountMkdMinor: 922500n,
        rateQuote: 'MKD',
      },
    });
    mocks.update.mockReturnValue({ set: mocks.updateValues });
    mocks.updateValues.mockReturnValue({
      where: () => ({ returning: async () => [{ id: payment.leadId }] }),
    });
    mocks.insert.mockImplementation(table => ({
      values: table === auditLog ? mocks.auditInsertValues : mocks.insertValues,
    }));
    mocks.auditInsertValues.mockImplementation(({ id }: { id: string }) => ({
      returning: async () => [{ id }],
    }));
    mocks.transaction.mockImplementation(async (_authority, work) =>
      work({
        query: { memberLeads: { findFirst: mocks.findLead } },
        select: () => ({
          from: (table: unknown) => ({
            where: () =>
              table === leadPaymentAttempts ? [] : { limit: () => ({ for: mocks.lockSwitch }) },
          }),
        }),
        update: mocks.update,
        insert: mocks.insert,
      })
    );
  });

  it.each(saleActions)('$name responds CLOSED without writes or revalidation', async ({ call }) => {
    expect(await call()).toEqual({
      success: false,
      code: 'CLOSED',
      error: 'pricing.CLOSED',
    });
    expect(mocks.lockSwitch).toHaveBeenCalledExactlyOnceWith('share');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
    expect(mocks.revalidate).not.toHaveBeenCalled();
  });

  it.each(saleActions)('$name preserves the open path', async ({ call, status, revalidates }) => {
    const session = agentSession();
    mocks.authorize.mockResolvedValue(session);
    mocks.lockSwitch.mockResolvedValue([{ value: { enabled: true, revision: 2 } }]);

    expect(await call()).toMatchObject({ success: true });
    expect(
      mocks.transaction.mock.calls.every(([authority]) => authority === session.authority)
    ).toBe(true);
    expect(mocks.lockSwitch).toHaveBeenCalledExactlyOnceWith('share');
    expect(mocks.lockSwitch).toHaveBeenCalledBefore(mocks.update);
    expect(mocks.update).toHaveBeenCalledExactlyOnceWith(memberLeads);
    expect(mocks.updateValues).toHaveBeenCalledWith(expect.objectContaining({ status }));
    if (status === 'payment_pending') {
      expect(mocks.insert).toHaveBeenCalledTimes(2);
      expect(mocks.insert).toHaveBeenNthCalledWith(1, leadPaymentAttempts);
      expect(mocks.insert).toHaveBeenNthCalledWith(2, auditLog);
      expect(mocks.insertValues).toHaveBeenCalledWith(
        expect.objectContaining({
          leadId: payment.leadId,
          tenantId: agent.tenantId,
          method: 'cash',
          saleId: 'sale-a',
          amount: 15000,
          currency: 'EUR',
          status: 'pending',
        })
      );
      expect(mocks.auditInsertValues).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          action: 'lead.cash_attempt_created',
          entityType: 'payment_attempt',
          tenantId: agent.tenantId,
          actorId: agent.id,
        })
      );
      expect(mocks.insertValues).toHaveBeenCalledBefore(mocks.auditInsertValues);
    } else {
      expect(mocks.insert).not.toHaveBeenCalled();
    }
    expect(mocks.revalidate).toHaveBeenCalledTimes(revalidates ? 1 : 0);
  });

  it.each(statusOnlyPaymentActions)(
    '$name refuses status-only payment for either switch state',
    async ({ call }) => {
      for (const enabled of [true, false]) {
        mocks.lockSwitch.mockResolvedValue([{ value: { enabled, revision: 2 } }]);
        expect(await call()).toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
      }
      expect(mocks.transaction).not.toHaveBeenCalled();
      expect(mocks.update).not.toHaveBeenCalled();
      expect(mocks.insert).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
      expect(mocks.revalidate).not.toHaveBeenCalled();
    }
  );

  it('denies a non-agent before opening any lead transaction', async () => {
    mocks.authorize.mockResolvedValue(authorizedSession(STAFF_A));

    const responses = await Promise.allSettled(
      [...saleActions, ...statusOnlyPaymentActions].map(({ call }) => call())
    );

    for (const response of responses) {
      if (response.status === 'fulfilled') {
        expect(response.value).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
      } else {
        expect(response.reason).toMatchObject({ message: 'Lead not found or access denied' });
      }
    }
    expect(mocks.transaction).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(mocks.auditInsertValues).not.toHaveBeenCalled();
  });
});
