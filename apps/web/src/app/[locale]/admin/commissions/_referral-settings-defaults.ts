import type { VersionedMemberReferralSettings } from '@/actions/member-referrals';

/** Shown until the settings are read. Without a tenant they cannot be saved. */
export const EMPTY_REFERRAL_SETTINGS: VersionedMemberReferralSettings = {
  tenantId: '',
  enabled: false,
  rewardType: 'fixed',
  fixedRewardCents: 0,
  percentRewardBps: null,
  settlementMode: 'credit_only',
  payoutThresholdCents: 0,
  fraudReviewEnabled: false,
  currencyCode: 'EUR',
  qualifyingEventType: 'first_paid_membership',
  version: '',
};
