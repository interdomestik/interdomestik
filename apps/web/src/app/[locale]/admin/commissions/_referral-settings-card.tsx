'use client';

import {
  getMemberReferralProgramSettings,
  updateMemberReferralProgramSettings,
  type VersionedMemberReferralSettings,
} from '@/actions/member-referrals';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import { isCurrencyCode } from '@/lib/utils/currency';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { formatRewardCents } from './_reward-amount';

export type ReadState = 'loading' | 'loaded' | 'failed';
type Settings = VersionedMemberReferralSettings;
/** `overtaken`: someone else saved meanwhile and the form shows the saved values. */
type SettingsNotice = 'overtaken' | 'save_failed' | 'save_unconfirmed';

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
async function save(settings: Settings): Promise<Outcome> {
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

/**
 * Owns the settings, their version and every answer about them. They are read when the page opens
 * and on retry, never because a list below was reloaded, so a draft is not touched from outside.
 */
export function ReferralSettingsCard() {
  const t = useTranslations('admin.commissions_page');
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  const [settingsRead, setSettingsRead] = useState<ReadState>('loading');
  const [referralSettings, setReferralSettings] = useState<Settings | null>(null);
  const [notice, setNotice] = useState<SettingsNotice | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saving = useRef(false);

  const readSettings = useCallback(async () => {
    setSettingsRead('loading');
    const read = await getMemberReferralProgramSettings().catch(() => null);
    if (read?.success) setReferralSettings(read.data);
    setSettingsRead(read?.success ? 'loaded' : 'failed');
  }, []);

  useEffect(() => {
    void readSettings();
  }, [readSettings]);

  function handleSettingsChange<Key extends keyof Settings>(key: Key, value: Settings[Key]) {
    setReferralSettings(current => (current ? { ...current, [key]: value } : current));
  }

  async function handleSaveReferralSettings() {
    if (!referralSettings || saving.current) return;
    saving.current = true;
    setIsSaving(true);
    setNotice(null);
    const outcome = await save(referralSettings);
    if (outcome.settings) setReferralSettings(outcome.settings);
    setNotice(outcome.notice);
    saving.current = false;
    setIsSaving(false);
  }

  const formatSettingsAmount = (amountCents: number) =>
    formatRewardCents(amountCents, referralSettings?.currencyCode ?? '', locale);

  return (
    <Card>
      <CardHeader>
        <CardTitle ref={heading} tabIndex={-1}>
          {t('settings.title')}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <OpsQueryState
          appearance="office"
          loading={settingsRead === 'loading'}
          error={settingsRead === 'failed'}
          errorTitle={t('settings.load_error')}
          onRetry={() => {
            heading.current?.focus();
            void readSettings();
          }}
        >
          {referralSettings && (
            // Locked while saving, so the form always equals what was sent.
            <fieldset disabled={isSaving} className="m-0 min-w-0 space-y-6 border-0 p-0">
              {notice && (
                <p role="alert" className="rounded-lg border p-4 font-medium">
                  {t(`settings.${notice}`)}
                </p>
              )}
              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-1">
                  <Label htmlFor="member-referrals-enabled">{t('settings.enable_title')}</Label>
                  <p className="text-sm text-muted-foreground">
                    {t('settings.enable_description')}
                  </p>
                </div>
                <Checkbox
                  id="member-referrals-enabled"
                  checked={referralSettings.enabled}
                  onCheckedChange={checked => handleSettingsChange('enabled', Boolean(checked))}
                />
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="reward-type">{t('settings.reward_type')}</Label>
                  <Select
                    value={referralSettings.rewardType}
                    onValueChange={value =>
                      handleSettingsChange('rewardType', value as Settings['rewardType'])
                    }
                    disabled={isSaving}
                  >
                    <SelectTrigger id="reward-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="fixed">{t('reward_types.fixed')}</SelectItem>
                      <SelectItem value="percent">{t('reward_types.percent')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="settlement-mode">{t('settings.settlement_mode')}</Label>
                  <Select
                    value={referralSettings.settlementMode}
                    onValueChange={value =>
                      handleSettingsChange('settlementMode', value as Settings['settlementMode'])
                    }
                    disabled={isSaving}
                  >
                    <SelectTrigger id="settlement-mode">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="credit_only">
                        {t('settlement_modes.credit_only')}
                      </SelectItem>
                      <SelectItem value="credit_or_payout">
                        {t('settlement_modes.credit_or_payout')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                {referralSettings.rewardType === 'fixed' ? (
                  <div className="space-y-2">
                    <Label htmlFor="fixed-reward-cents">{t('settings.fixed_reward')}</Label>
                    <Input
                      id="fixed-reward-cents"
                      type="number"
                      min={0}
                      value={referralSettings.fixedRewardCents ?? 0}
                      onChange={event =>
                        handleSettingsChange('fixedRewardCents', Number(event.target.value) || 0)
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t('settings.current_reward', {
                        amount: formatSettingsAmount(referralSettings.fixedRewardCents ?? 0),
                      })}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <Label htmlFor="percent-reward-bps">{t('settings.percent_reward')}</Label>
                    <Input
                      id="percent-reward-bps"
                      type="number"
                      min={0}
                      max={10000}
                      value={referralSettings.percentRewardBps ?? 0}
                      onChange={event =>
                        handleSettingsChange('percentRewardBps', Number(event.target.value) || 0)
                      }
                    />
                    <p className="text-xs text-muted-foreground">
                      {t('settings.current_reward', {
                        amount: `${((referralSettings.percentRewardBps ?? 0) / 100).toFixed(2)}%`,
                      })}
                    </p>
                  </div>
                )}

                <div className="space-y-2">
                  <Label htmlFor="payout-threshold-cents">{t('settings.payout_threshold')}</Label>
                  <Input
                    id="payout-threshold-cents"
                    type="number"
                    min={0}
                    value={referralSettings.payoutThresholdCents}
                    onChange={event =>
                      handleSettingsChange('payoutThresholdCents', Number(event.target.value) || 0)
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="currency-code">{t('settings.currency_code')}</Label>
                  <Input
                    id="currency-code"
                    maxLength={3}
                    value={referralSettings.currencyCode}
                    onChange={event =>
                      handleSettingsChange('currencyCode', event.target.value.toUpperCase())
                    }
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="qualifying-event-type">{t('settings.qualifying_event')}</Label>
                  <Select
                    value={referralSettings.qualifyingEventType}
                    onValueChange={value =>
                      handleSettingsChange(
                        'qualifyingEventType',
                        value as Settings['qualifyingEventType']
                      )
                    }
                    disabled={isSaving}
                  >
                    <SelectTrigger id="qualifying-event-type">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="first_paid_membership">
                        {t('qualifying_event_types.first_paid_membership')}
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border p-4">
                <div className="space-y-1">
                  <Label htmlFor="fraud-review-enabled">{t('settings.fraud_review_title')}</Label>
                  <p className="text-sm text-muted-foreground">
                    {t('settings.fraud_review_description')}
                  </p>
                </div>
                <Checkbox
                  id="fraud-review-enabled"
                  checked={referralSettings.fraudReviewEnabled}
                  onCheckedChange={checked =>
                    handleSettingsChange('fraudReviewEnabled', Boolean(checked))
                  }
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => void handleSaveReferralSettings()}
                  disabled={isSaving || !isCurrencyCode(referralSettings.currencyCode)}
                >
                  {t('settings.save')}
                </Button>
              </div>
            </fieldset>
          )}
        </OpsQueryState>
      </CardContent>
    </Card>
  );
}
