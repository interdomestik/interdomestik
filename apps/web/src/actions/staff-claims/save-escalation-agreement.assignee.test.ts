import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import * as nextCache from 'next/cache';
import { describe, expect, it, vi } from 'vitest';

import { saveClaimEscalationAgreementCore } from './save-escalation-agreement.core';

// Order #112.5: who reaches the idempotency helper, under which actor, and the re-check before a
// (replayed) success is answered.
const mockRunCommercialActionWithIdempotency = vi.hoisted(() => vi.fn());
const mockCanStaffChangeCase = vi.hoisted(() => vi.fn(async () => true));

vi.mock('@interdomestik/domain-claims', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-claims')>()),
  canStaffChangeCase: (...args: unknown[]) => mockCanStaffChangeCase(...(args as [])),
}));
vi.mock('@interdomestik/domain-claims/staff-claims/save-escalation-agreement', () => ({
  saveClaimEscalationAgreementCore: vi.fn(),
}));
vi.mock('@/lib/commercial-action-idempotency', () => ({
  runCommercialActionWithIdempotency: (...args: unknown[]) =>
    mockRunCommercialActionWithIdempotency(...args),
}));

const authority = mintTestTenantAuthority('tenant-1', { userId: 'staff-1', role: 'staff' });

describe('saveClaimEscalationAgreementCore assignee gate', () => {
  const terms = {
    decisionNextStatus: 'negotiation' as const,
    decisionReason: 'Member accepted negotiation as the next recovery path.',
    feePercentage: 15,
    legalActionCapPercentage: 25,
    minimumFee: 25,
    paymentAuthorizationState: 'authorized' as const,
    termsVersion: '2026-03-v1',
  };
  const staffSession = {
    user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
    session: { id: 'session-1' },
  } as never;

  it('answers a blank claim ID before the helper or the assignment check', async () => {
    vi.clearAllMocks();
    const result = await saveClaimEscalationAgreementCore({
      ...terms,
      authority,
      claimId: '  ',
      idempotencyKey: 'agreement-blank',
      session: staffSession,
    });

    expect(result).toEqual({ success: false, error: 'Claim ID is required' });
    expect(mockCanStaffChangeCase).not.toHaveBeenCalled();
    expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
  });

  it('refuses a session that does not match the authority principal before the helper', async () => {
    vi.clearAllMocks();
    const result = await saveClaimEscalationAgreementCore({
      ...terms,
      authority: mintTestTenantAuthority('tenant-1', { userId: 'staff-2', role: 'staff' }),
      claimId: 'claim-1',
      idempotencyKey: 'agreement-completed-by-staff-1',
      session: staffSession,
    });

    expect(result).toEqual({ success: false, error: 'Unauthorized' });
    expect(mockCanStaffChangeCase).not.toHaveBeenCalled();
    expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
  });

  it('reserves under the bound principal and re-checks the assignment before answering success', async () => {
    vi.clearAllMocks();
    const revalidatePath = vi
      .spyOn(nextCache, 'revalidatePath')
      .mockImplementation(() => undefined);
    // A replayed success: the helper returns the stored outcome without running the command.
    mockRunCommercialActionWithIdempotency.mockResolvedValueOnce({ success: true, data: {} });
    mockCanStaffChangeCase.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const result = await saveClaimEscalationAgreementCore({
      ...terms,
      authority,
      claimId: 'claim-1',
      idempotencyKey: 'agreement-replayed',
      session: staffSession,
    });

    expect(result).toEqual({ success: false, error: 'Claim not found or access denied' });
    expect(mockRunCommercialActionWithIdempotency).toHaveBeenCalledWith(
      expect.objectContaining({ scope: { kind: 'tenant', actorUserId: 'staff-1', authority } })
    );
    expect(mockCanStaffChangeCase).toHaveBeenCalledTimes(2);
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
