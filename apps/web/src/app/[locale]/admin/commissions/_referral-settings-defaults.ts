import type { VersionedMemberReferralSettings } from '@/actions/member-referrals';
import { isCurrencyCode } from '@/lib/utils/currency';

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

/** Without a good read there is no tenant, and nothing that could be saved. */
export function canSaveSettings({ tenantId, currencyCode }: VersionedMemberReferralSettings) {
  return tenantId !== '' && isCurrencyCode(currencyCode);
}
