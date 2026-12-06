import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import * as domainSave from '@interdomestik/domain-claims/staff-claims/save-success-fee-collection';
import * as nextCache from 'next/cache';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { logAuditEvent } from '@/lib/audit';
import { saveSuccessFeeCollectionCore } from './save-success-fee-collection.core';

vi.mock('@interdomestik/domain-claims/staff-claims/save-success-fee-collection', () => ({
  saveSuccessFeeCollectionCore: vi.fn(),
}));

vi.mock('@/lib/audit', () => ({
  logAuditEvent: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
}));

const authority = mintTestTenantAuthority('tenant-1');

describe('saveSuccessFeeCollectionCore', () => {
  const LOCALES = ['sq', 'en', 'sr', 'mk', 'de'] as const;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('revalidates locale-scoped staff claim paths after a successful save', async () => {
    const requestHeaders = new Headers({ 'user-agent': 'Vitest' });

    vi.spyOn(domainSave, 'saveSuccessFeeCollectionCore').mockResolvedValueOnce({
      success: true,
      data: {
        claimId: 'claim-1',
        collectionMethod: 'payment_method_charge',
        currencyCode: 'EUR',
        deductionAllowed: false,
        feeAmount: '150.00',
        hasStoredPaymentMethod: true,
        invoiceDueAt: null,
        paymentAuthorizationState: 'authorized',
        recoveredAmount: '1000.00',
        resolvedAt: '2026-03-12T00:00:00.000Z',
        subscriptionId: 'sub-1',
      },
    });

    const result = await saveSuccessFeeCollectionCore({
      authority,
      claimId: 'claim-1',
      deductionAllowed: false,
      recoveredAmount: 1000,
      requestHeaders,
      session: {
        user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
        session: { id: 'session-1' },
      } as never,
    });

    expect(result.success).toBe(true);
    const [[domainParams, domainDeps]] = vi.mocked(domainSave.saveSuccessFeeCollectionCore).mock
      .calls;
    expect(domainParams).toMatchObject({
      claimId: 'claim-1',
      requestHeaders,
    });
    expect(domainDeps).toEqual({ logAuditEvent });
    const revalidatePathMock = vi.mocked(nextCache.revalidatePath);
    expect(
      revalidatePathMock.mock.calls.map(
        ([path]: Parameters<typeof nextCache.revalidatePath>) => path
      )
    ).toEqual([
      ...LOCALES.map(locale => `/${locale}/staff/claims/claim-1`),
      ...LOCALES.map(locale => `/${locale}/staff/claims`),
    ]);
    expect(revalidatePathMock).toHaveBeenCalledTimes(LOCALES.length * 2);
  });

  it('preserves a claim-scope refusal without refreshing staff claim pages', async () => {
    const denied = { success: false, error: 'Claim not found or access denied' } as const;
    vi.mocked(domainSave.saveSuccessFeeCollectionCore).mockResolvedValueOnce(denied);

    await expect(
      saveSuccessFeeCollectionCore({
        authority,
        claimId: 'claim-outside-staff-scope',
        deductionAllowed: false,
        recoveredAmount: 1000,
        requestHeaders: new Headers(),
        session: {
          user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
          session: { id: 'session-1' },
        } as never,
      })
    ).resolves.toEqual(denied);

    expect(domainSave.saveSuccessFeeCollectionCore).toHaveBeenCalledTimes(1);
    expect(nextCache.revalidatePath).not.toHaveBeenCalled();
  });
});
