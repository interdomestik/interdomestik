import type { MemberReferralProgramSettings as Settings } from '@/actions/member-referrals';

/** Fields that only mean something together: an amount belongs to its kind and its currency. */
const TOGETHER: readonly (readonly (keyof Settings)[])[] = [
  ['rewardType', 'fixedRewardCents', 'percentRewardBps', 'currencyCode'],
  ['payoutThresholdCents', 'currencyCode'],
  ['enabled'],
  ['settlementMode'],
  ['fraudReviewEnabled'],
  ['qualifyingEventType'],
];

/**
 * Fresh settings with the form's own unsaved changes on top. Where someone else saved a change to
 * the same fields meanwhile, the saved values win and `overtaken` says so: neither side is lost
 * without a word.
 */
export function mergeSettingsDraft(
  base: Settings | null,
  draft: Settings | null,
  fresh: Settings
): { settings: Settings; overtaken: boolean } {
  if (!base || !draft || base.tenantId !== fresh.tenantId) {
    return { settings: fresh, overtaken: false };
  }
  const savedByOthers = (fields: readonly (keyof Settings)[]) =>
    fields.some(field => fresh[field] !== base[field]);
  // An edit that equals the saved value is done; only the others are still open.
  const open = (Object.keys(draft) as (keyof Settings)[]).filter(
    field => draft[field] !== base[field] && draft[field] !== fresh[field]
  );
  // A shared field such as the currency is blocked by any of its groups.
  const blocked = open.filter(field =>
    TOGETHER.some(fields => fields.includes(field) && savedByOthers(fields))
  );
  const kept = open.filter(field => !blocked.includes(field)).map(field => [field, draft[field]]);
  return {
    settings: { ...fresh, ...Object.fromEntries(kept) },
    overtaken: blocked.length > 0,
  };
}
