import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  runAuthenticatedAction: vi.fn(),
  startPayment: vi.fn(),
}));

vi.mock('@/lib/safe-action', () => ({
  actionFailure: vi.fn((code: string) => ({ success: false, code })),
  runAuthenticatedAction: hoisted.runAuthenticatedAction,
}));

vi.mock('@interdomestik/domain-leads', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-leads')>()),
  startPayment: hoisted.startPayment,
}));

import { startPaymentAction } from './payment';

const agentSession = {
  user: {
    id: 'agent-1',
    role: 'agent',
    tenantId: 'tenant-1',
  },
};

const accepted = {
  leadId: 'lead-1',
  planVersionId: 'version-1',
  termsVersion: 'terms-1',
  rateId: 'rate-1',
  amountMkdMinor: 922500n,
  collectionCurrency: 'MKD',
  channel: 'cash',
  operationKey: 'purchase-1',
} as const;

const authority = mintTestTenantAuthority('tenant-1');

function paymentContextWithBranch(branchId: string | null) {
  return {
    scope: {
      actorAgentId: 'agent-1',
      attributedAgentId: null,
      branchId,
    },
    authority,
    session: agentSession,
    tenantId: 'tenant-1',
    userRole: 'agent',
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hoisted.runAuthenticatedAction.mockImplementation(async callback =>
    callback(paymentContextWithBranch('branch-1'))
  );
  hoisted.startPayment.mockResolvedValue({
    ok: true,
    attemptId: 'pay_attempt_1',
    method: 'cash',
    status: 'pending',
  });
});

describe('startPaymentAction', () => {
  it('refuses a card request before payment creation', async () => {
    await expect(startPaymentAction({ ...accepted, channel: 'card' })).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(hoisted.startPayment).not.toHaveBeenCalled();
  });

  it('passes tenant, agent, and branch scope into payment creation', async () => {
    await expect(startPaymentAction(accepted)).resolves.toEqual({
      attemptId: 'pay_attempt_1',
      method: 'cash',
      status: 'pending',
    });

    expect(hoisted.startPayment).toHaveBeenCalledWith(
      {
        agentId: 'agent-1',
        branchId: 'branch-1',
        authority,
      },
      accepted
    );
  });

  it.each([{ amountCents: 15000 }, { tenantId: 'foreign' }, { agentId: 'forged' }])(
    'rejects extra price or identity fields before payment creation (%j)',
    async injected => {
      await expect(startPaymentAction({ ...accepted, ...injected })).resolves.toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(hoisted.startPayment).not.toHaveBeenCalled();
    }
  );

  it.each([undefined, 'USD'])(
    'rejects the accepted currency %s before payment creation',
    async collectionCurrency => {
      await expect(startPaymentAction({ ...accepted, collectionCurrency })).resolves.toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(hoisted.startPayment).not.toHaveBeenCalled();
    }
  );

  it('rejects callers without agent branch scope before payment creation', async () => {
    hoisted.runAuthenticatedAction.mockImplementationOnce(async callback =>
      callback(paymentContextWithBranch(null))
    );

    await expect(startPaymentAction(accepted)).rejects.toThrow(/unauthorized/i);
    expect(hoisted.startPayment).not.toHaveBeenCalled();
  });
});
