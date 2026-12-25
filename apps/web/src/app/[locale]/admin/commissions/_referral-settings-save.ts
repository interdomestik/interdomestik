import {
  getMemberReferralProgramSettings,
  updateMemberReferralProgramSettings,
  type VersionedMemberReferralSettings,
} from '@/actions/member-referrals';

export type Settings = VersionedMemberReferralSettings;
/** `overtaken`: someone else saved meanwhile and the form shows the saved values. */
export type SettingsNotice = 'overtaken' | 'save_failed' | 'save_unconfirmed';

function valuesToSave(settings: Settings) {
  const { rewardType, fixedRewardCents, percentRewardBps } = settings;
  return {
    enabled: settings.enabled,
    rewardType,
    fixedRewardCents: rewardType === 'fixed' ? (fixedRewardCents ?? 0) : null,
    percentRewardBps: rewardType === 'percent' ? (percentRewardBps ?? 0) : null,
    settlementMode: settings.settlementMode,
    payoutThresholdCents: settings.payoutThresholdCents,
    fraudReviewEnabled: settings.fraudReviewEnabled,
    currencyCode: settings.currencyCode,
    qualifyingEventType: settings.qualifyingEventType,
  };
}

type Outcome = Readonly<{ settings?: Settings; notice: SettingsNotice | null }>;

/** Without an answer one fresh read tells what happened; only a failed read leaves it open. */
async function findOut(sent: ReturnType<typeof valuesToSave>, version: string): Promise<Outcome> {
  const read = await getMemberReferralProgramSettings().catch(() => null);
  if (!read?.success) return { notice: 'save_unconfirmed' };
  const stored: Record<string, unknown> = valuesToSave(read.data);
  if (Object.entries(sent).every(([field, value]) => stored[field] === value)) {
    return { settings: read.data, notice: null };
  }
  if (read.data.version === version) return { notice: 'save_failed' };
  return { settings: read.data, notice: 'overtaken' };
}

/** The server decides by version; the form only shows what it answers. */
export async function saveSettings(settings: Settings): Promise<Outcome> {
  const sent = valuesToSave(settings);
  const answer = await updateMemberReferralProgramSettings({
    observedVersion: settings.version,
    ...sent,
  }).catch(() => null);
  if (!answer) return findOut(sent, settings.version);
  if (answer.success) return { settings: answer.data, notice: null };
  if (answer.code === 'CONFLICT') return { settings: answer.data, notice: 'overtaken' };
  return { notice: 'save_failed' };
}
