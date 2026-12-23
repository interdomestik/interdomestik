import type { MemberReferralProgramSettings } from '@/actions/member-referrals';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import { toIntlLocaleTag } from '@/lib/utils/intl-locale';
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
import { useRef } from 'react';

export type ReadState = 'loading' | 'loaded' | 'failed';

/** `overtaken`: someone else saved the same fields meanwhile and the form shows their values. */
export type SettingsNotice = 'overtaken' | 'save_failed' | 'save_unconfirmed';

type ReferralSettingsCardProps = {
  notice: SettingsNotice | null;
  settingsRead: ReadState;
  referralSettings: MemberReferralProgramSettings | null;
  isPending: boolean;
  onRetry: () => void;
  handleSettingsChange: <Key extends keyof MemberReferralProgramSettings>(
    key: Key,
    value: MemberReferralProgramSettings[Key]
  ) => void;
  handleSaveReferralSettings: () => void;
};

export function ReferralSettingsCard({
  notice,
  settingsRead,
  referralSettings,
  isPending,
  onRetry,
  handleSettingsChange,
  handleSaveReferralSettings,
}: Readonly<ReferralSettingsCardProps>) {
  const t = useTranslations('admin.commissions_page');
  const locale = useLocale();
  const heading = useRef<HTMLHeadingElement>(null);
  const formatSettingsAmount = (amountCents: number) =>
    new Intl.NumberFormat(toIntlLocaleTag(locale), {
      style: 'currency',
      currency: referralSettings?.currencyCode || 'EUR',
    }).format(amountCents / 100);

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
          loading={settingsRead === 'loading' && !referralSettings}
          error={settingsRead === 'failed'}
          errorTitle={t('settings.load_error')}
          onRetry={() => {
            heading.current?.focus();
            onRetry();
          }}
        >
          {referralSettings && (
            // While a change is saved nothing can be typed that its answer would overwrite.
            <fieldset disabled={isPending} className="m-0 min-w-0 space-y-6 border-0 p-0">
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
                      handleSettingsChange(
                        'rewardType',
                        value as MemberReferralProgramSettings['rewardType']
                      )
                    }
                    disabled={isPending}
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
                      handleSettingsChange(
                        'settlementMode',
                        value as MemberReferralProgramSettings['settlementMode']
                      )
                    }
                    disabled={isPending}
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
                        value as MemberReferralProgramSettings['qualifyingEventType']
                      )
                    }
                    disabled={isPending}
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
                  onClick={handleSaveReferralSettings}
                  disabled={isPending || settingsRead !== 'loaded'}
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
