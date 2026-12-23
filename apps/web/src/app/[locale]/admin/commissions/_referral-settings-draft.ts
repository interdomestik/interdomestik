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
  const settings = { ...fresh };
  let overtaken = false;
  for (const fields of TOGETHER) {
    const edited = fields.filter(field => draft[field] !== base[field]);
    const open = edited.some(field => draft[field] !== fresh[field]);
    if (!open) continue;
    if (fields.some(field => fresh[field] !== base[field])) overtaken = true;
    else Object.assign(settings, Object.fromEntries(edited.map(field => [field, draft[field]])));
  }
  if (overtaken) {
    // A shared field must not slip in through its other group.
    for (const fields of TOGETHER) {
      if (fields.some(field => fresh[field] !== base[field])) {
        for (const field of fields) Object.assign(settings, { [field]: fresh[field] });
      }
    }
  }
  return { settings, overtaken };
}
