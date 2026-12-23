import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@interdomestik/domain-users/admin/access', () => ({
  requireTenantAdminSession: vi.fn(async () => {
    throw new Error('Unauthorized');
  }),
}));

vi.mock('@interdomestik/domain-referrals/member-referrals/settings', () => ({
  getMemberReferralProgramSettingsCore: vi.fn(),
  readMemberReferralSettingsForSave: vi.fn(),
  saveMemberReferralSettings: vi.fn(),
}));

vi.mock('@/lib/audit', () => ({ logAuditEvent: vi.fn(() => Promise.resolve()) }));
vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimitForAction: vi.fn(() => Promise.resolve({ limited: false })),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import type { Session } from './member-referrals/context';
import {
  getMemberReferralProgramSettingsCore,
  updateMemberReferralProgramSettingsCore,
} from './member-referrals/settings.core';

const whole = {
  observedVersion: 'v1',
  enabled: true,
  rewardType: 'fixed',
  fixedRewardCents: 750,
  percentRewardBps: null,
  settlementMode: 'credit_only',
  payoutThresholdCents: 1000,
  fraudReviewEnabled: false,
  currencyCode: 'MKD',
  qualifyingEventType: 'first_paid_membership',
};

describe('member-referrals settings core', () => {
  it('throws Unauthorized when non-admin reads referral settings', async () => {
    await expect(
      getMemberReferralProgramSettingsCore({
        session: { user: { id: 'u1', role: 'user' } } as unknown as NonNullable<Session>,
        authority: null,
      })
    ).rejects.toThrow('Unauthorized');
  });

  it('throws Unauthorized when non-admin updates referral settings', async () => {
    await expect(
      updateMemberReferralProgramSettingsCore({
        session: { user: { id: 'u1', role: 'user' } } as unknown as NonNullable<Session>,
        authority: null,
        requestHeaders: new Headers(),
        data: { enabled: true },
      })
    ).rejects.toThrow('Unauthorized');
  });

  it('rejects renewal as a qualifying event for referral settings updates', async () => {
    const { requireTenantAdminSession } = await import('@interdomestik/domain-users/admin/access');
    vi.mocked(requireTenantAdminSession).mockResolvedValueOnce(undefined as never);

    const result = await updateMemberReferralProgramSettingsCore({
      session: {
        user: { id: 'u1', role: 'admin', tenantId: 'tenant-1' },
      } as unknown as NonNullable<Session>,
      authority: mintTestTenantAuthority('tenant-1'),
      requestHeaders: new Headers(),
      data: { ...whole, qualifyingEventType: 'renewal' },
    });

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error).toBe('Validation failed');
    }
  });

  const save = async (data: unknown) => {
    const { requireTenantAdminSession } = await import('@interdomestik/domain-users/admin/access');
    vi.mocked(requireTenantAdminSession).mockResolvedValueOnce(undefined as never);
    return updateMemberReferralProgramSettingsCore({
      session: {
        user: { id: 'u1', role: 'admin', tenantId: 'tenant-1' },
      } as unknown as NonNullable<Session>,
      authority: mintTestTenantAuthority('tenant-1'),
      requestHeaders: new Headers(),
      data,
    });
  };

  it.each(['A1!', 'EU', 'eur', 'EURO', 'XQZ', ''])(
    'refuses the currency %j before any write',
    async currencyCode => {
      const { saveMemberReferralSettings } =
        await import('@interdomestik/domain-referrals/member-referrals/settings');
      vi.mocked(saveMemberReferralSettings).mockClear();
      expect(await save({ ...whole, currencyCode })).toEqual({
        success: false,
        error: 'Validation failed',
      });
      expect(saveMemberReferralSettings).not.toHaveBeenCalled();
    }
  );

  it('refuses a save that does not say which version it was made from', async () => {
    const { observedVersion: _version, ...withoutVersion } = whole;
    expect(await save(withoutVersion)).toEqual({ success: false, error: 'Validation failed' });
  });

  it.each([
    ['a missing field', { enabled: undefined }],
    ['no amount', { fixedRewardCents: null }],
    ['two amounts', { percentRewardBps: 500 }],
    ['the amount of the other kind', { rewardType: 'percent' }],
  ])('refuses %s, because it could not be saved as it was sent', async (_name, change) => {
    const { saveMemberReferralSettings } =
      await import('@interdomestik/domain-referrals/member-referrals/settings');
    vi.mocked(saveMemberReferralSettings).mockClear();
    expect(await save({ ...whole, ...change })).toEqual({
      success: false,
      error: 'Validation failed',
    });
    expect(saveMemberReferralSettings).not.toHaveBeenCalled();
  });

  it.each([
    ['a change', { success: true, changed: true }, 1],
    ['a repeat without a change', { success: true, changed: false }, 0],
    ['a conflict', { success: false, code: 'CONFLICT', error: 'x' }, 0],
  ])(
    'records the audit event for %s only when something was written',
    async (_n, answer, events) => {
      const { saveMemberReferralSettings } =
        await import('@interdomestik/domain-referrals/member-referrals/settings');
      const { logAuditEvent } = await import('@/lib/audit');
      vi.mocked(logAuditEvent).mockClear();
      vi.mocked(saveMemberReferralSettings).mockResolvedValueOnce(answer as never);

      const { observedVersion: _version, ...settings } = whole;
      const result = await save(whole);

      expect(result).toEqual(answer);
      expect(saveMemberReferralSettings).toHaveBeenLastCalledWith({
        authority: expect.anything(),
        observedVersion: 'v1',
        settings,
      });
      expect(logAuditEvent).toHaveBeenCalledTimes(events);
      if (events) {
        expect(logAuditEvent).toHaveBeenCalledWith(
          expect.objectContaining({ metadata: { keys: Object.keys(settings) } })
        );
      }
    }
  );
});
