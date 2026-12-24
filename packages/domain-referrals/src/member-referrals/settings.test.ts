import { db, withTenantContext } from '@interdomestik/database';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The guarded save runs on PostgreSQL: packages/database/test/member-referral-settings-version.rls.test.ts
import { getMemberReferralProgramSettingsCore } from './settings';

vi.mock('@interdomestik/database', () => {
  const db = {
    query: {
      memberReferralSettings: {
        findFirst: vi.fn(),
      },
    },
  };
  return {
    db,
    withTenantContext: vi.fn(async (_ctx: unknown, cb: (tx: any) => unknown) => cb(db)),
  };
});

vi.mock('@interdomestik/database/schema', () => ({
  memberReferralSettings: {
    tenantId: 'tenantId',
    enabled: 'enabled',
    rewardType: 'rewardType',
    fixedRewardCents: 'fixedRewardCents',
    percentRewardBps: 'percentRewardBps',
    referredMemberRewardType: 'referredMemberRewardType',
    referredMemberFixedRewardCents: 'referredMemberFixedRewardCents',
    referredMemberPercentRewardBps: 'referredMemberPercentRewardBps',
    settlementMode: 'settlementMode',
    payoutThresholdCents: 'payoutThresholdCents',
    fraudReviewEnabled: 'fraudReviewEnabled',
    currencyCode: 'currencyCode',
    qualifyingEventType: 'qualifyingEventType',
  },
}));

vi.mock('drizzle-orm', async importOriginal => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();

  return {
    ...actual,
    eq: vi.fn((left, right) => [left, right]),
    and: vi.fn((...args) => args),
  };
});

describe('member referral settings', () => {
  const authority = mintTestTenantAuthority('tenant-1');

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns safe defaults when no settings row exists', async () => {
    (db.query.memberReferralSettings.findFirst as any).mockResolvedValue(null);

    const result = await getMemberReferralProgramSettingsCore({
      authority,
    });

    expect(withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        tenantId: 'tenant-1',
        enabled: false,
        rewardType: 'fixed',
        fixedRewardCents: 0,
        percentRewardBps: null,
        settlementMode: 'credit_only',
        payoutThresholdCents: 0,
        fraudReviewEnabled: false,
        currencyCode: 'EUR',
        qualifyingEventType: 'first_paid_membership',
      });
    }
  });

  it('returns safe defaults when the referral settings table is missing locally', async () => {
    (db.query.memberReferralSettings.findFirst as any).mockRejectedValue({
      cause: { code: '42P01' },
      message: 'relation "member_referral_settings" does not exist',
    });

    const result = await getMemberReferralProgramSettingsCore({
      authority,
    });

    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        tenantId: 'tenant-1',
        enabled: false,
        rewardType: 'fixed',
        fixedRewardCents: 0,
        percentRewardBps: null,
        settlementMode: 'credit_only',
        payoutThresholdCents: 0,
        fraudReviewEnabled: false,
        currencyCode: 'EUR',
        qualifyingEventType: 'first_paid_membership',
      });
    }
  });
});
