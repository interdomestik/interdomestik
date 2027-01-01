import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  convertLeadToMember: vi.fn(),
  sendMemberActivationInvite: vi.fn(),
  reserveConversionInvite: vi.fn(),
}));

vi.mock('@/lib/member-activation-invite', () => ({
  sendMemberActivationInvite: hoisted.sendMemberActivationInvite,
}));
vi.mock('./activation-invite-outcome', () => ({
  reserveConversionInvite: hoisted.reserveConversionInvite,
}));
vi.mock('@/lib/notifications', () => ({ notifyPaymentVerificationUpdate: vi.fn() }));
vi.mock('@interdomestik/database/pilot-switch', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database/pilot-switch')>()),
  assertNewSalesOpen: vi.fn(),
}));
vi.mock('@interdomestik/domain-leads/convert', () => ({
  convertLeadToMember: hoisted.convertLeadToMember,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: async (_authority: unknown, callback: (tx: unknown) => unknown) =>
    callback(createTx()),
}));

import type { ProtectedActionContext } from '@/lib/safe-action';
import { verifyCashAttemptCore } from './verify-attempt';

const pendingAttempt = {
  versionToken: '2026-11-23 09:30:00.123456',
  attempt: {
    id: 'att-1',
    leadId: 'lead-1',
    saleId: 'sale-1',
    status: 'pending',
    amount: 1000,
    currency: 'EUR',
  },
  // The same row answers the locking read of the linked sale.
  tier: 'standard',
  governingLaw: 'XK',
  listPriceMinor: 1000n,
  priceCurrency: 'EUR',
  lead: { id: 'lead-1', agentId: 'agent-1', branchId: 'branch-1', status: 'payment_pending' },
  agentEmail: 'agent@example.test',
};

function createTx() {
  const chain: Record<string, unknown> = {
    limit: () => Promise.resolve([pendingAttempt]),
    for: () => Promise.resolve([pendingAttempt]),
  };
  for (const step of ['from', 'innerJoin', 'where']) chain[step] = () => chain;
  return {
    select: () => chain,
    update: () => ({
      set: () => ({
        where: () => ({ returning: () => Promise.resolve([{ id: 'att-1' }]) }),
      }),
    }),
    insert: () => ({
      values: ({ id }: { id: string }) => ({ returning: () => Promise.resolve([{ id }]) }),
    }),
  };
}

const ctx = {
  tenantId: 'tenant-1',
  userRole: 'tenant_admin',
  session: { user: { id: 'staff-1', role: 'tenant_admin', branchId: null } },
  authority: mintTestTenantAuthority('tenant-1', {
    purpose: 'session',
    userId: 'staff-1',
    role: 'tenant_admin',
  }),
  scope: { branchId: null, actorAgentId: null, attributedAgentId: null },
} as unknown as ProtectedActionContext;
const approve = {
  observedVersion: pendingAttempt.versionToken,
  attemptId: 'att-1',
  decision: 'approve' as const,
};

// ACQ-2b2: the member is invited after the conversion committed; a failed invite never undoes it.
describe('verifyCashAttemptCore activation invite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.reserveConversionInvite.mockResolvedValue({ subject: 'member-1', id: 'activation-1' });
    hoisted.convertLeadToMember.mockResolvedValue({
      userId: 'member-1',
      memberNumber: 'M-1',
      email: 'member@example.test',
      lastCoveredDay: '2028-08-31',
    });
  });

  it('invites the committed email and reports it sent', async () => {
    hoisted.sendMemberActivationInvite.mockResolvedValue({ sent: true });

    await expect(verifyCashAttemptCore(ctx, approve)).resolves.toMatchObject({
      success: true,
      status: 'succeeded',
      userId: 'member-1',
      lastCoveredDay: '2028-08-31',
      invite: 'sent',
    });
    expect(hoisted.sendMemberActivationInvite).toHaveBeenCalledWith({
      email: 'member@example.test',
      tenantId: 'tenant-1',
      delivery: expect.objectContaining({ subject: 'member-1', id: 'activation-1' }),
    });
  });

  it('keeps the membership and logs no email when the invite fails', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    hoisted.sendMemberActivationInvite.mockResolvedValue({
      sent: false,
      reason: 'delivery_failed',
    });

    await expect(verifyCashAttemptCore(ctx, approve)).resolves.toMatchObject({
      success: true,
      status: 'succeeded',
      lastCoveredDay: '2028-08-31',
      invite: 'pending',
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain('example.test');
    log.mockRestore();
  });
  it('settles suppression without logging a delivery failure', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    hoisted.sendMemberActivationInvite.mockResolvedValue({
      sent: false,
      reason: 'email_suppressed',
    });
    try {
      const result = await verifyCashAttemptCore(ctx, approve);
      expect(result).toMatchObject({
        success: true,
        lastCoveredDay: '2028-08-31',
        invite: 'skipped',
      });
      expect(log).not.toHaveBeenCalled();
    } finally {
      log.mockRestore();
    }
  });
});
