import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import * as domainSave from '@interdomestik/domain-claims/staff-claims/save-escalation-agreement';
import * as nextCache from 'next/cache';
import { describe, expect, it, vi } from 'vitest';

import { logAuditEvent } from '@/lib/audit';
import { saveClaimEscalationAgreementCore } from './save-escalation-agreement.core';

const mockBuildCaseWriteReplay = vi.hoisted(() => vi.fn());
const replay = { idempotencyKey: 'replay-marker' };

vi.mock('@interdomestik/domain-claims/staff-claims/save-escalation-agreement', () => ({
  saveClaimEscalationAgreementCore: vi.fn(),
}));

// The action only builds the key; the domain command reads and records it in its locked transaction.
vi.mock('@/lib/commercial-action-idempotency', () => ({
  buildCaseWriteReplay: (...args: unknown[]) => mockBuildCaseWriteReplay(...args),
}));

const LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;
const REVALIDATED_LOCALE_PATHS = [
  ...LOCALES.map(locale => `/${locale}/staff/claims/claim-1`),
  ...LOCALES.map(locale => `/${locale}/staff/claims`),
];

const authority = mintTestTenantAuthority('tenant-1');

describe('saveClaimEscalationAgreementCore', () => {
  it('revalidates locale-scoped staff claim paths after a successful save', async () => {
    vi.clearAllMocks();
    mockBuildCaseWriteReplay.mockReturnValue(replay);
    const requestHeaders = new Headers({ 'user-agent': 'Vitest escalation agreement' });
    const revalidatePathSpy = vi
      .spyOn(nextCache, 'revalidatePath')
      .mockImplementation(() => undefined);

    vi.spyOn(domainSave, 'saveClaimEscalationAgreementCore').mockResolvedValueOnce({
      success: true,
      data: {
        acceptedAt: '2026-03-12T00:00:00.000Z',
        claimId: 'claim-1',
        decisionNextStatus: 'negotiation',
        decisionReason: 'Member accepted negotiation as the next recovery path.',
        feePercentage: 15,
        legalActionCapPercentage: 25,
        minimumFee: '25.00',
        paymentAuthorizationState: 'authorized',
        signedAt: '2026-03-12T00:00:00.000Z',
        termsVersion: '2026-03-v1',
      },
    });

    const result = await saveClaimEscalationAgreementCore({
      authority,
      claimId: 'claim-1',
      decisionNextStatus: 'negotiation',
      decisionReason: 'Member accepted negotiation as the next recovery path.',
      feePercentage: 15,
      idempotencyKey: 'agreement-1',
      legalActionCapPercentage: 25,
      minimumFee: 25,
      paymentAuthorizationState: 'authorized',
      requestHeaders,
      session: {
        user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
        session: { id: 'session-1' },
      } as never,
      termsVersion: '2026-03-v1',
    });

    expect(result.success).toBe(true);
    const [[domainParams, domainDeps]] = vi.mocked(domainSave.saveClaimEscalationAgreementCore).mock
      .calls;
    expect(domainParams).toMatchObject({
      claimId: 'claim-1',
      decisionNextStatus: 'negotiation',
      decisionReason: 'Member accepted negotiation as the next recovery path.',
      requestHeaders,
    });
    // Nothing is reserved or replayed outside the command: it receives the key for its transaction.
    expect(domainDeps).toEqual({ logAuditEvent, replay });
    expect(mockBuildCaseWriteReplay).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'staff-claims.save-escalation-agreement',
        idempotencyKey: 'agreement-1',
      })
    );
    expect(revalidatePathSpy.mock.calls.map(([path]) => path)).toEqual(REVALIDATED_LOCALE_PATHS);
    expect(revalidatePathSpy).toHaveBeenCalledTimes(REVALIDATED_LOCALE_PATHS.length);
  });

  it('preserves Unauthorized for missing staff session before idempotency', async () => {
    vi.clearAllMocks();

    const result = await saveClaimEscalationAgreementCore({
      authority,
      claimId: 'claim-1',
      decisionNextStatus: 'negotiation',
      decisionReason: 'Member accepted negotiation as the next recovery path.',
      feePercentage: 15,
      idempotencyKey: 'agreement-unauthorized',
      legalActionCapPercentage: 25,
      minimumFee: 25,
      paymentAuthorizationState: 'authorized',
      requestHeaders: new Headers(),
      session: null,
      termsVersion: '2026-03-v1',
    });

    expect(result).toEqual({ success: false, error: 'Unauthorized' });
    expect(mockBuildCaseWriteReplay).not.toHaveBeenCalled();
  });

  it('preserves the domain refusal without refreshing staff claim paths', async () => {
    vi.clearAllMocks();
    mockBuildCaseWriteReplay.mockReturnValue(replay);
    const denial = { success: false, error: 'Claim not found or access denied' } as const;
    vi.mocked(domainSave.saveClaimEscalationAgreementCore).mockResolvedValueOnce(denial);

    await expect(
      saveClaimEscalationAgreementCore({
        authority,
        claimId: 'other-claim',
        decisionNextStatus: 'negotiation',
        decisionReason: 'Member accepted negotiation as the next recovery path.',
        feePercentage: 15,
        idempotencyKey: 'agreement-outside-scope',
        legalActionCapPercentage: 25,
        minimumFee: 25,
        paymentAuthorizationState: 'authorized',
        session: {
          user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
          session: { id: 'session-1' },
        } as never,
        termsVersion: '2026-03-v1',
      })
    ).resolves.toEqual(denial);
    expect(domainSave.saveClaimEscalationAgreementCore).toHaveBeenCalledOnce();
    expect(nextCache.revalidatePath).not.toHaveBeenCalled();
  });

  it.each(['member', 'agent'] as const)(
    'refuses an authenticated %s before checking idempotency or saving',
    async role => {
      vi.clearAllMocks();
      const revalidatePath = vi
        .spyOn(nextCache, 'revalidatePath')
        .mockImplementation(() => undefined);
      const actor = { id: `${role}-1`, role, tenantId: 'tenant-1' };

      const result = await saveClaimEscalationAgreementCore({
        authority: mintTestTenantAuthority(actor.tenantId, { userId: actor.id, role }),
        claimId: 'claim-1',
        decisionNextStatus: 'negotiation',
        decisionReason: 'Member accepted negotiation as the next recovery path.',
        feePercentage: 15,
        idempotencyKey: 'agreement-wrong-role',
        legalActionCapPercentage: 25,
        minimumFee: 25,
        paymentAuthorizationState: 'authorized',
        session: { user: actor, session: { id: 'session-1' } } as never,
        termsVersion: '2026-03-v1',
      });

      expect(result).toEqual({ success: false, error: 'Unauthorized' });
      expect(mockBuildCaseWriteReplay).not.toHaveBeenCalled();
      expect(domainSave.saveClaimEscalationAgreementCore).not.toHaveBeenCalled();
      expect(revalidatePath).not.toHaveBeenCalled();
    }
  );
});
