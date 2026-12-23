'use client';

import { OpsEmptyState } from '@/components/ops/OpsEmptyState';
import { OpsQueryState } from '@/components/ops/OpsQueryState';
import {
  bulkApproveCommissions,
  getAllCommissions,
  getGlobalCommissionSummary,
  updateCommissionStatus,
} from '@/actions/commissions.admin';
import { Commission, CommissionStatus, CommissionSummary } from '@/actions/commissions.types';
import {
  getMemberReferralProgramSettings,
  listMemberReferralRewards,
  updateMemberReferralProgramSettings,
  updateMemberReferralRewardStatus,
  type MemberReferralAdminRewardRow,
  type MemberReferralProgramSettings,
} from '@/actions/member-referrals';
import { toIntlLocaleTag } from '@/lib/utils/intl-locale';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  Checkbox,
  CardTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@interdomestik/ui';
import { Check, Clock, DollarSign } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useRef, useState, useTransition } from 'react';

import {
  ReferralSettingsCard,
  type ReadState,
  type SettingsNotice,
} from './_referral-settings-card';
import { mergeSettingsDraft } from './_referral-settings-draft';

/** `refreshing`: a list that was read successfully is being read again; it stays on screen. */
type ListState = ReadState | 'refreshing';

function startRead(state: ListState): ListState {
  return state === 'loaded' || state === 'refreshing' ? 'refreshing' : 'loading';
}

const REFERRAL_STATUS_TRANSITIONS: Record<
  MemberReferralAdminRewardRow['status'],
  Array<MemberReferralAdminRewardRow['status']>
> = {
  pending: ['approved', 'void'],
  approved: ['credited', 'paid', 'void'],
  credited: ['paid', 'void'],
  paid: [],
  void: [],
};

function removeCommissionId(ids: string[], id: string) {
  return ids.filter(selectedId => selectedId !== id);
}

function updateCommissionSelection(ids: string[], id: string, checked: boolean) {
  return checked ? [...new Set([...ids, id])] : removeCommissionId(ids, id);
}

function createCommissionRemovalUpdater(id: string) {
  return (current: string[]) => removeCommissionId(current, id);
}

function createCommissionSelectionUpdater(id: string, checked: boolean) {
  return (current: string[]) => updateCommissionSelection(current, id, checked);
}

export default function AdminCommissionsPage() {
  const t = useTranslations('admin.commissions_page');
  const tList = useTranslations('common.officeList');
  const tCommon = useTranslations('common');
  const locale = useLocale();
  const [commissions, setCommissions] = useState<Commission[]>([]);
  const [summary, setSummary] = useState<CommissionSummary | null>(null);
  const [referralRewards, setReferralRewards] = useState<MemberReferralAdminRewardRow[]>([]);
  const [selectedCommissionIds, setSelectedCommissionIds] = useState<string[]>([]);
  const [commissionActionError, setCommissionActionError] = useState<string | null>(null);
  const [commissionRead, setCommissionRead] = useState<ListState>('loading');
  const [rewardRead, setRewardRead] = useState<ListState>('loading');
  const [settingsRead, setSettingsRead] = useState<ReadState>('loading');
  const [referralSettings, setReferralSettings] = useState<MemberReferralProgramSettings | null>(
    null
  );
  const [isPending, startTransition] = useTransition();
  const [settingsNotice, setSettingsNotice] = useState<SettingsNotice | null>(null);
  const [rewardActionError, setRewardActionError] = useState<string | null>(null);
  /** As last read or saved, and as the form shows them: the difference is the unsaved draft. */
  const settingsBase = useRef<MemberReferralProgramSettings | null>(null);
  const settingsDraft = useRef<MemberReferralProgramSettings | null>(null);
  const latestRead = useRef(0);
  const rewardsHeading = useRef<HTMLHeadingElement>(null);
  const commissionsHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void loadData();
  }, []);

  async function loadData() {
    const read = ++latestRead.current;
    setCommissionRead(startRead);
    setRewardRead(startRead);
    setSettingsRead('loading');
    const [commSettled, sumSettled, settingsSettled, rewardsSettled] = await Promise.allSettled([
      getAllCommissions(),
      getGlobalCommissionSummary(),
      getMemberReferralProgramSettings(),
      listMemberReferralRewards({ limit: 50 }),
    ]);
    if (read !== latestRead.current) return;

    const commResult = commSettled.status === 'fulfilled' ? commSettled.value : null;
    const sumResult = sumSettled.status === 'fulfilled' ? sumSettled.value : null;
    const settingsResult = settingsSettled.status === 'fulfilled' ? settingsSettled.value : null;
    const rewardsResult = rewardsSettled.status === 'fulfilled' ? rewardsSettled.value : null;

    if (commResult?.success && commResult.data) {
      setCommissions(commResult.data);
      const pendingIds = new Set(
        commResult.data.filter(row => row.status === 'pending').map(row => row.id)
      );
      setSelectedCommissionIds(current => current.filter(id => pendingIds.has(id)));
      setCommissionRead('loaded');
    } else {
      const error = commResult?.success === false ? commResult.error : undefined;
      setCommissionRead('failed');
      // Only the server's post-authorization read failure permits retaining visible rows.
      if (error !== 'Failed to fetch commissions') {
        setCommissions([]);
        setSelectedCommissionIds([]);
      }
    }
    if (sumResult?.success && sumResult.data) setSummary(sumResult.data);
    applyReferralReads(settingsResult, rewardsResult);
  }

  function showSettings(settings: MemberReferralProgramSettings | null) {
    settingsDraft.current = settings;
    setReferralSettings(settings);
  }

  function retryList(heading: HTMLHeadingElement | null) {
    heading?.focus();
    void loadData();
  }

  function applyReferralReads(
    settingsResult: Awaited<ReturnType<typeof getMemberReferralProgramSettings>> | null,
    rewardsResult: Awaited<ReturnType<typeof listMemberReferralRewards>> | null
  ) {
    if (settingsResult?.success && settingsResult.data) {
      const { data } = settingsResult;
      const merged = mergeSettingsDraft(settingsBase.current, settingsDraft.current, data);
      settingsBase.current = data;
      showSettings(merged.settings);
      if (merged.overtaken) setSettingsNotice('overtaken');
      setSettingsRead('loaded');
    } else {
      showSettings(null);
      setSettingsNotice(null);
      setSettingsRead('failed');
    }
    if (rewardsResult?.success && rewardsResult.data) {
      setReferralRewards(rewardsResult.data);
      setRewardRead('loaded');
    } else {
      setRewardRead('failed');
      if (
        rewardsResult?.success !== false ||
        rewardsResult.error !== 'Failed to list referral rewards'
      ) {
        setReferralRewards([]);
      }
    }
  }

  function handleStatusChange(id: string, newStatus: CommissionStatus) {
    if (commissionRead !== 'loaded' || isPending) return;
    startTransition(async () => {
      setCommissionActionError(null);
      const result = await updateCommissionStatus(id, newStatus).catch(() => null);
      if (!result) {
        setCommissionActionError(t('commissions.action_unconfirmed'));
        await loadData();
      } else if (result.success) {
        setSelectedCommissionIds(createCommissionRemovalUpdater(id));
        await loadData();
      } else {
        setCommissionActionError(result.error ?? t('commissions.action_failed'));
      }
    });
  }

  function handleCommissionSelection(id: string, checked: boolean) {
    setSelectedCommissionIds(createCommissionSelectionUpdater(id, checked));
  }

  const selectedVisibleIds = selectedCommissionIds.filter(id =>
    commissions.some(row => row.id === id && row.status === 'pending')
  );
  const canBulkApprove = commissionRead === 'loaded' && !isPending && selectedVisibleIds.length > 0;

  function handleBulkApprove() {
    if (!canBulkApprove) return;
    startTransition(async () => {
      setCommissionActionError(null);
      const result = await bulkApproveCommissions(selectedVisibleIds).catch(() => null);
      if (!result) {
        setCommissionActionError(t('commissions.action_unconfirmed'));
        await loadData();
      } else if (result.success) {
        setSelectedCommissionIds([]);
        await loadData();
      } else {
        setCommissionActionError(result.error ?? t('commissions.action_failed'));
      }
    });
  }

  function handleReferralStatusChange(
    rewardId: string,
    newStatus: MemberReferralAdminRewardRow['status']
  ) {
    if (rewardRead !== 'loaded' || isPending) return;
    startTransition(async () => {
      setRewardActionError(null);
      const result = await updateMemberReferralRewardStatus(rewardId, newStatus).catch(() => null);
      if (!result) setRewardActionError(t('rewards.action_unconfirmed'));
      else if (!result.success) setRewardActionError(t('rewards.action_failed'));
      // Without an answer the change may be saved, so the current list is read again.
      if (!result || result.success) await loadData();
    });
  }

  function handleSettingsChange<Key extends keyof MemberReferralProgramSettings>(
    key: Key,
    value: MemberReferralProgramSettings[Key]
  ) {
    const current = settingsDraft.current;
    if (current) showSettings({ ...current, [key]: value });
  }

  function handleSaveReferralSettings() {
    if (settingsRead !== 'loaded' || !referralSettings || isPending) return;
    startTransition(async () => {
      setSettingsNotice(null);
      const result = await updateMemberReferralProgramSettings({
        enabled: referralSettings.enabled,
        rewardType: referralSettings.rewardType,
        fixedRewardCents:
          referralSettings.rewardType === 'fixed' ? (referralSettings.fixedRewardCents ?? 0) : null,
        percentRewardBps:
          referralSettings.rewardType === 'percent'
            ? (referralSettings.percentRewardBps ?? 0)
            : null,
        settlementMode: referralSettings.settlementMode,
        payoutThresholdCents: referralSettings.payoutThresholdCents,
        fraudReviewEnabled: referralSettings.fraudReviewEnabled,
        currencyCode: referralSettings.currencyCode,
        qualifyingEventType: referralSettings.qualifyingEventType,
      }).catch(() => null);

      if (!result) {
        // No answer: the settings may be saved. The fresh read shows them and keeps the draft.
        setSettingsNotice('save_unconfirmed');
        await loadData();
      } else if (result.success && result.data) {
        settingsBase.current = result.data;
        showSettings(result.data);
      } else {
        setSettingsNotice('save_failed');
      }
    });
  }

  const formatAmount = (amount: string, currency = 'EUR') => {
    return new Intl.NumberFormat(toIntlLocaleTag(locale), { style: 'currency', currency }).format(
      Number.parseFloat(amount)
    );
  };

  const formatRewardAmount = (reward: MemberReferralAdminRewardRow) =>
    new Intl.NumberFormat(toIntlLocaleTag(locale), {
      style: 'currency',
      currency: reward.currencyCode,
    }).format(reward.rewardCents / 100);

  const formatDate = (value: string | Date | null | undefined) => {
    if (!value) return '-';
    return new Intl.DateTimeFormat(toIntlLocaleTag(locale), { dateStyle: 'medium' }).format(
      typeof value === 'string' ? new Date(value) : value
    );
  };

  const availableReferralStatusOptions = (status: MemberReferralAdminRewardRow['status']) => {
    const nextStatuses = REFERRAL_STATUS_TRANSITIONS[status] ?? [];
    return [status, ...nextStatuses];
  };

  // A reload after a row change keeps both lists where they are; it is announced once, off screen.
  const refreshing = commissionRead === 'refreshing' || rewardRead === 'refreshing';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
        <p className="text-muted-foreground">{t('description')}</p>
      </div>

      {summary ? (
        <div className="grid gap-4 sm:grid-cols-4">
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-amber-500" />
                <span className="text-sm text-muted-foreground">{t('summary.pending')}</span>
              </div>
              <p className="text-2xl font-bold">€{summary.totalPending.toFixed(2)}</p>
              <p className="text-xs text-muted-foreground">
                {t('summary.items', { count: summary.pendingCount })}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-2">
                <Check className="h-4 w-4 text-blue-500" />
                <span className="text-sm text-muted-foreground">{t('summary.approved')}</span>
              </div>
              <p className="text-2xl font-bold">€{summary.totalApproved.toFixed(2)}</p>
              <p className="text-xs text-muted-foreground">
                {t('summary.items', { count: summary.approvedCount })}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-emerald-500" />
                <span className="text-sm text-muted-foreground">{t('summary.paid')}</span>
              </div>
              <p className="text-2xl font-bold">€{summary.totalPaid.toFixed(2)}</p>
              <p className="text-xs text-muted-foreground">
                {t('summary.items', { count: summary.paidCount })}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-6">
              <div className="flex items-center gap-2">
                <DollarSign className="h-4 w-4 text-primary" />
                <span className="text-sm text-muted-foreground">{t('summary.total_owed')}</span>
              </div>
              <p className="text-2xl font-bold">
                €{(summary.totalPending + summary.totalApproved).toFixed(2)}
              </p>
              <p className="text-xs text-muted-foreground">
                {t('summary.items', {
                  count: summary.pendingCount + summary.approvedCount,
                })}
              </p>
            </CardContent>
          </Card>
        </div>
      ) : null}

      <ReferralSettingsCard
        notice={settingsNotice}
        settingsRead={settingsRead}
        referralSettings={referralSettings}
        isPending={isPending}
        onRetry={() => void loadData()}
        handleSettingsChange={handleSettingsChange}
        handleSaveReferralSettings={handleSaveReferralSettings}
      />

      <Card>
        <CardHeader>
          <CardTitle ref={rewardsHeading} tabIndex={-1}>
            {t('rewards.title')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {rewardActionError && (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
              >
                {rewardActionError}
              </div>
            )}
            <OpsQueryState
              appearance="office"
              loading={rewardRead === 'loading'}
              error={rewardRead === 'failed'}
              errorLabel={referralRewards.length ? tList('staleAfterReadFailure') : undefined}
              onRetry={() => retryList(rewardsHeading.current)}
            >
              {referralRewards.length === 0 && (
                <OpsEmptyState officeState="empty" officeTitle={t('rewards.empty')} />
              )}
            </OpsQueryState>
            {referralRewards.map(reward => (
              <div
                key={reward.id}
                className="flex flex-col gap-4 rounded-lg border p-4 lg:flex-row lg:items-center lg:justify-between"
              >
                <div className="space-y-1">
                  <p className="font-medium">
                    {t('rewards.reward_label', {
                      id: reward.id.slice(0, 8),
                      amount: formatRewardAmount(reward),
                    })}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {t('rewards.referrer_label', { id: reward.referrerMemberId.slice(0, 8) })} •{' '}
                    {t('rewards.referred_member_label', {
                      id: reward.referredMemberId.slice(0, 8),
                    })}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t(`qualifying_event_types.${reward.qualifyingEventType}`)} •{' '}
                    {formatDate(reward.earnedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <Select
                    value={reward.status}
                    onValueChange={value =>
                      handleReferralStatusChange(
                        reward.id,
                        value as MemberReferralAdminRewardRow['status']
                      )
                    }
                    disabled={
                      rewardRead !== 'loaded' ||
                      isPending ||
                      availableReferralStatusOptions(reward.status).length < 2
                    }
                  >
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {availableReferralStatusOptions(reward.status).map(status => (
                        <SelectItem key={status} value={status}>
                          {t(`statuses.${status}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle ref={commissionsHeading} tabIndex={-1}>
              {t('commissions.title')}
            </CardTitle>
            <Button
              type="button"
              variant="outline"
              disabled={!canBulkApprove}
              onClick={handleBulkApprove}
              data-testid="bulk-approve-commissions"
            >
              {t('commissions.bulk_approve')}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          <div className="space-y-3">
            {commissionActionError ? (
              <div
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
                data-testid="commission-control-violation"
              >
                {commissionActionError}
              </div>
            ) : null}
            <OpsQueryState
              appearance="office"
              loading={commissionRead === 'loading'}
              error={commissionRead === 'failed'}
              errorLabel={commissions.length ? tList('staleAfterReadFailure') : undefined}
              onRetry={() => retryList(commissionsHeading.current)}
            >
              {commissions.length === 0 && (
                <OpsEmptyState officeState="empty" officeTitle={t('commissions.empty')} />
              )}
            </OpsQueryState>
            {commissions.map(c => (
              <div
                key={c.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4"
                data-testid={`commission-row-${c.id}`}
              >
                <div className="flex items-start gap-3">
                  <Checkbox
                    checked={selectedCommissionIds.includes(c.id)}
                    onCheckedChange={checked => handleCommissionSelection(c.id, Boolean(checked))}
                    disabled={commissionRead !== 'loaded' || isPending || c.status !== 'pending'}
                    data-testid={`commission-select-${c.id}`}
                  />
                  <div className="space-y-1">
                    <p className="font-medium">{c.agentName}</p>
                    <p className="text-sm text-muted-foreground">
                      {c.memberName || t('commissions.unknown_member')} •{' '}
                      {t(`commission_types.${c.type}`)}
                    </p>
                    <p className="text-xs text-muted-foreground">{formatDate(c.earnedAt)}</p>
                  </div>
                </div>
                <div className="flex items-center gap-4">
                  <span className="whitespace-nowrap font-semibold text-lg">
                    {formatAmount(c.amount)}
                  </span>
                  <Select
                    value={c.status}
                    onValueChange={v => handleStatusChange(c.id, v as CommissionStatus)}
                    disabled={commissionRead !== 'loaded' || isPending}
                  >
                    <SelectTrigger className="w-40">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="pending">{t('statuses.pending')}</SelectItem>
                      <SelectItem value="approved">{t('statuses.approved')}</SelectItem>
                      <SelectItem value="paid">{t('statuses.paid')}</SelectItem>
                      <SelectItem value="void">{t('statuses.void')}</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
      <output className="sr-only" aria-live="polite">
        {refreshing ? tCommon('loading') : ''}
      </output>
    </div>
  );
}
