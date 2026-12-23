import type { MemberReferralProgramSettings } from '@/actions/member-referrals';
import { describe, expect, it } from 'vitest';
import { mergeSettingsDraft } from './_referral-settings-draft';

const base = {
  tenantId: 'tenant-1',
  enabled: true,
  rewardType: 'fixed',
  fixedRewardCents: 750,
  percentRewardBps: null,
  settlementMode: 'credit_only',
  payoutThresholdCents: 1000,
  fraudReviewEnabled: true,
  currencyCode: 'EUR',
  qualifyingEventType: 'first_paid_membership',
} as MemberReferralProgramSettings;

type Change = Partial<MemberReferralProgramSettings>;
const merge = (mine: Change, theirs: Change) =>
  mergeSettingsDraft(base, { ...base, ...mine }, { ...base, ...theirs });

describe('mergeSettingsDraft', () => {
  it('takes the saved settings when nothing was edited', () => {
    expect(merge({}, { fixedRewardCents: 900 })).toEqual({
      settings: { ...base, fixedRewardCents: 900 },
      overtaken: false,
    });
  });

  it('keeps an edit beside another person’s change to other fields', () => {
    expect(merge({ payoutThresholdCents: 4321 }, { fixedRewardCents: 900 })).toEqual({
      settings: { ...base, payoutThresholdCents: 4321, fixedRewardCents: 900 },
      overtaken: false,
    });
  });

  it.each<[string, Change, Change]>([
    [
      'the kind of reward changed under an edited amount',
      { fixedRewardCents: 900 },
      { rewardType: 'percent', fixedRewardCents: null, percentRewardBps: 500 },
    ],
    ['both changed the same amount', { fixedRewardCents: 900 }, { fixedRewardCents: 800 }],
    [
      'the currency changed under an edited threshold',
      { payoutThresholdCents: 4321 },
      { currencyCode: 'MKD' },
    ],
    [
      'the currency was edited while the threshold changed',
      { currencyCode: 'MKD' },
      { payoutThresholdCents: 2000 },
    ],
  ])('shows the saved values and says so when %s', (_name, mine, theirs) => {
    expect(merge(mine, theirs)).toEqual({ settings: { ...base, ...theirs }, overtaken: true });
  });

  it('is no conflict when both made the same change', () => {
    expect(merge({ fixedRewardCents: 900 }, { fixedRewardCents: 900 }).overtaken).toBe(false);
  });

  it('never carries a draft into another tenant', () => {
    const fresh = { ...base, tenantId: 'tenant-2' };
    expect(mergeSettingsDraft(base, { ...base, fixedRewardCents: 900 }, fresh)).toEqual({
      settings: fresh,
      overtaken: false,
    });
  });
});
