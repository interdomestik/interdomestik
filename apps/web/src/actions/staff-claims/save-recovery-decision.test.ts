import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import * as domainSave from '@interdomestik/domain-claims';
import * as nextCache from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { logAuditEvent } from '@/lib/audit';
import { kickClaimNotificationDeliveries } from '@/lib/claim-notification-delivery-kick';
import { saveRecoveryDecisionCore } from './save-recovery-decision.core';

const mockRunCommercialActionWithIdempotency = vi.fn();
const mockCanStaffChangeCase = vi.fn();

vi.mock('@interdomestik/domain-claims', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/domain-claims')>()),
  saveStaffRecoveryDecisionCore: vi.fn(),
  canStaffChangeCase: (...args: unknown[]) => mockCanStaffChangeCase(...args),
}));

vi.mock('@/lib/audit', () => ({
  logAuditEvent: vi.fn(),
}));

vi.mock('@/lib/claim-notification-delivery-kick', () => ({
  kickClaimNotificationDeliveries: vi.fn(),
}));

vi.mock('@/lib/commercial-action-idempotency', () => ({
  runCommercialActionWithIdempotency: (...args: unknown[]) =>
    mockRunCommercialActionWithIdempotency(...args),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const authority = mintTestTenantAuthority('tenant-1', { userId: 'staff-1', role: 'staff' });

describe('saveRecoveryDecisionCore', () => {
  const LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;
  const REVALIDATED_LOCALE_PATHS = [
    ...LOCALES.map(locale => `/${locale}/staff/claims/claim-1`),
    ...LOCALES.map(locale => `/${locale}/staff/claims`),
    ...LOCALES.map(locale => `/${locale}/member/claims/claim-1`),
    ...LOCALES.map(locale => `/${locale}/member/claims`),
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    mockRunCommercialActionWithIdempotency.mockImplementation(async ({ execute }) => execute());
    mockCanStaffChangeCase.mockResolvedValue(true);
  });

  it('refuses a staff member who is not the assignee before reserving or replaying a key', async () => {
    mockCanStaffChangeCase.mockResolvedValueOnce(false);

    const result = await saveRecoveryDecisionCore({
      authority,
      claimId: 'colleague-claim',
      decisionType: 'accepted',
      idempotencyKey: 'decision-colleague',
      session: { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } } as never,
    });

    expect(result).toEqual({ success: false, error: 'Claim not found or access denied' });
    expect(mockCanStaffChangeCase).toHaveBeenCalledWith(authority, 'colleague-claim');
    expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
    expect(domainSave.saveStaffRecoveryDecisionCore).not.toHaveBeenCalled();
  });

  it('uses business inputs for idempotency and revalidates staff and member claim paths', async () => {
    const requestHeaders = new Headers({ 'user-agent': 'Vitest recovery decision' });
    const revalidatePathSpy = vi
      .spyOn(nextCache, 'revalidatePath')
      .mockImplementation(() => undefined);

    vi.spyOn(domainSave, 'saveStaffRecoveryDecisionCore').mockResolvedValueOnce({
      success: true,
      deliveryIds: ['delivery-1'],
      data: {
        decidedAt: '2026-03-12T00:00:00.000Z',
        declineReasonCode: 'insufficient_evidence',
        explanation: 'Not enough evidence for staff-led recovery.',
        memberDescription: 'We could not confirm enough evidence to pursue staff-led recovery.',
        memberLabel: 'Declined for staff-led recovery',
        staffLabel: 'Declined for staff-led recovery',
        status: 'declined',
      },
    });

    const result = await saveRecoveryDecisionCore({
      authority,
      claimId: 'claim-1',
      decisionType: 'declined',
      declineReasonCode: 'insufficient_evidence',
      explanation: 'Not enough evidence for staff-led recovery.',
      idempotencyKey: 'decision-1',
      requestHeaders,
      session: {
        user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
        session: { id: 'session-1' },
      } as never,
    });

    expect(result.success).toBe(true);
    expect(mockRunCommercialActionWithIdempotency).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'staff-claims.save-recovery-decision',
        scope: {
          kind: 'tenant',
          actorUserId: 'staff-1',
          authority,
        },
        idempotencyKey: 'decision-1',
        requestFingerprint: {
          claimId: 'claim-1',
          decisionType: 'declined',
          declineReasonCode: 'insufficient_evidence',
          explanation: 'Not enough evidence for staff-led recovery.',
        },
      })
    );

    const [[domainParams, domainDeps]] = vi.mocked(domainSave.saveStaffRecoveryDecisionCore).mock
      .calls;
    expect(domainParams).toMatchObject({
      claimId: 'claim-1',
      decisionType: 'declined',
      declineReasonCode: 'insufficient_evidence',
      explanation: 'Not enough evidence for staff-led recovery.',
      requestHeaders,
    });
    expect(domainDeps).toEqual({ logAuditEvent });
    expect(kickClaimNotificationDeliveries).toHaveBeenCalledWith(authority, ['delivery-1']);
    expect(revalidatePathSpy.mock.calls.map(([path]) => path)).toEqual(REVALIDATED_LOCALE_PATHS);
    expect(revalidatePathSpy).toHaveBeenCalledTimes(REVALIDATED_LOCALE_PATHS.length);
  });

  it('preserves Unauthorized for missing staff session before idempotency', async () => {
    const result = await saveRecoveryDecisionCore({
      authority,
      claimId: 'claim-1',
      decisionType: 'accepted',
      explanation: 'Evidence is sufficient for staff-led recovery.',
      idempotencyKey: 'decision-unauthorized',
      requestHeaders: new Headers(),
      session: null,
    });

    expect(result).toEqual({ success: false, error: 'Unauthorized' });
    expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
  });

  it('preserves a claim-scope refusal without scheduling delivery or refreshing claims', async () => {
    const denied = { success: false, error: 'Claim not found or access denied' } as const;
    vi.mocked(domainSave.saveStaffRecoveryDecisionCore).mockResolvedValueOnce(denied);

    await expect(
      saveRecoveryDecisionCore({
        authority,
        claimId: 'claim-outside-staff-scope',
        decisionType: 'accepted',
        explanation: 'Evidence is sufficient for staff-led recovery.',
        idempotencyKey: 'decision-outside-scope',
        requestHeaders: new Headers(),
        session: {
          user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
          session: { id: 'session-1' },
        } as never,
      })
    ).resolves.toEqual(denied);

    expect(domainSave.saveStaffRecoveryDecisionCore).toHaveBeenCalledTimes(1);
    expect(kickClaimNotificationDeliveries).not.toHaveBeenCalled();
    expect(nextCache.revalidatePath).not.toHaveBeenCalled();
  });

  it.each(['member', 'agent'] as const)(
    'refuses an authenticated %s before saving or refreshing the claim',
    async role => {
      const actor = { id: `${role}-1`, role, tenantId: 'tenant-1' };
      const result = await saveRecoveryDecisionCore({
        authority: mintTestTenantAuthority(actor.tenantId, { userId: actor.id, role }),
        claimId: 'claim-1',
        decisionType: 'accepted',
        explanation: 'Evidence is sufficient for staff-led recovery.',
        idempotencyKey: 'decision-wrong-role',
        requestHeaders: new Headers(),
        session: { user: actor, session: { id: 'session-1' } } as never,
      });

      expect(result).toEqual({ success: false, error: 'Unauthorized' });
      expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
      expect(domainSave.saveStaffRecoveryDecisionCore).not.toHaveBeenCalled();
      expect(logAuditEvent).not.toHaveBeenCalled();
      expect(kickClaimNotificationDeliveries).not.toHaveBeenCalled();
      expect(nextCache.revalidatePath).not.toHaveBeenCalled();
    }
  );

  it('refuses a mismatched authority before reading an idempotent result', async () => {
    const result = await saveRecoveryDecisionCore({
      authority,
      claimId: 'claim-1',
      decisionType: 'accepted',
      idempotencyKey: 'decision-mismatch',
      session: { user: { id: 'staff-2', role: 'staff', tenantId: 'tenant-1' } } as never,
    });

    expect(result).toEqual({ success: false, error: 'Unauthorized' });
    expect(mockRunCommercialActionWithIdempotency).not.toHaveBeenCalled();
  });

  it('does not dispatch deliveries or refresh claims when the domain refuses the decision', async () => {
    const denial = { success: false, error: 'Claim not found or access denied' } as const;
    vi.mocked(domainSave.saveStaffRecoveryDecisionCore).mockResolvedValueOnce({
      ...denial,
      deliveryIds: ['unexpected-delivery'],
    });

    await expect(
      saveRecoveryDecisionCore({
        authority,
        claimId: 'other-claim',
        decisionType: 'accepted',
        explanation: 'Evidence is sufficient for staff-led recovery.',
        idempotencyKey: 'decision-outside-scope',
        session: {
          user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
          session: { id: 'session-1' },
        } as never,
      })
    ).resolves.toEqual(denial);
    expect(domainSave.saveStaffRecoveryDecisionCore).toHaveBeenCalledOnce();
    expect(kickClaimNotificationDeliveries).not.toHaveBeenCalled();
    expect(nextCache.revalidatePath).not.toHaveBeenCalled();
  });

  it('re-checks the assignment before answering a replayed success', async () => {
    // A replayed success: the helper returns the stored outcome without running the command.
    mockRunCommercialActionWithIdempotency.mockResolvedValueOnce({ success: true, data: {} });
    mockCanStaffChangeCase.mockResolvedValueOnce(true).mockResolvedValueOnce(false);

    const result = await saveRecoveryDecisionCore({
      authority,
      claimId: 'claim-1',
      decisionType: 'accepted',
      idempotencyKey: 'decision-replayed',
      session: { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } } as never,
    });

    expect(result).toEqual({ success: false, error: 'Claim not found or access denied' });
    expect(mockCanStaffChangeCase).toHaveBeenCalledTimes(2);
    expect(domainSave.saveStaffRecoveryDecisionCore).not.toHaveBeenCalled();
    expect(nextCache.revalidatePath).not.toHaveBeenCalled();
  });
});
