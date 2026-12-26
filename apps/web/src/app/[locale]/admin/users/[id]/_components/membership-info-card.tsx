import { Status, type StatusTone } from '@/components/office/office-parts';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui/components/card';
import { getRoleLabel } from '@/lib/roles-i18n';
import { getTranslations } from 'next-intl/server';
import { formatPilotDate } from '@/lib/utils/date';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import type { AdminTenantOption } from '@/components/admin/admin-tenant-selector';
import { TenantClassificationControls } from '@/features/admin/users/components/tenant-classification-controls';

export async function MembershipInfoCard({
  locale,
  subscription,
  membershipSource,
  coverageEnd = null,
  providerStatus = null,
  membershipStatus,
  membershipTone,
  isMembershipProfile,
  role,
  tenantClassificationPending = false,
  currentTenantId,
  canReassignTenant,
  tenantOptions,
  userId,
}: {
  locale: string;
  membershipSource: 'sponsor' | 'subscription' | 'period' | 'none';
  coverageEnd?: Date | null;
  providerStatus?: string | null;
  subscription: {
    planId: string;
    currentPeriodStart: Date | null;
    currentPeriodEnd: Date | null;
    cancelAtPeriodEnd: boolean;
    gracePeriodEndsAt?: Date | null;
  } | null;
  membershipStatus: string;
  membershipTone: StatusTone;
  isMembershipProfile: boolean;
  role: string;
  tenantClassificationPending?: boolean;
  currentTenantId: string | null;
  canReassignTenant: boolean;
  tenantOptions: AdminTenantOption[];
  userId: string;
}): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.member_profile' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });

  let cancellationStatus = tCommon('none');
  if (subscription) {
    cancellationStatus = subscription.cancelAtPeriodEnd ? tCommon('yes') : tCommon('no');
  }

  const lifecycleDetail =
    subscription && isMembershipProfile
      ? getLifecycleDetail({
          status: membershipStatus,
          locale,
          periodStart: subscription.currentPeriodStart,
          periodEnd: coverageEnd ?? subscription.currentPeriodEnd,
          gracePeriodEndsAt: subscription.gracePeriodEndsAt ?? null,
          fallback: tCommon('none'),
          formatMessage: (key, date) => t(`status_context.${key}`, { date }),
        })
      : null;

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">
          {t(isMembershipProfile ? 'sections.membership' : 'sections.account')}
        </CardTitle>
      </CardHeader>
      <CardContent className="divide-y text-sm [&>div]:py-2 [&>div:first-child]:pt-0 [&>div:last-child]:pb-0">
        {isMembershipProfile ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-muted-foreground">{t('labels.source')}</span>
              <span>{t(`source.${membershipSource}`)}</span>
            </div>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <span className="text-muted-foreground">{t('labels.period_start')}</span>
              <span>
                {formatPilotDate(subscription?.currentPeriodStart ?? null, locale, tCommon('none'))}
              </span>
            </div>
            {coverageEnd ? (
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <span className="text-muted-foreground">{t('labels.coverage_end')}</span>
                <span>
                  {formatLastCoveredDay(
                    coverageEnd,
                    locale,
                    tCommon('none'),
                    subscription?.currentPeriodStart
                  )}
                </span>
              </div>
            ) : null}
            {providerStatus ? (
              <div
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1"
                data-testid="provider-lifecycle"
              >
                <span className="text-muted-foreground">{t('labels.provider_lifecycle')}</span>
                <span>{t(`provider_status.${providerStatus}`)}</span>
              </div>
            ) : null}
          </>
        ) : null}
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">
            {t(isMembershipProfile ? 'labels.status' : 'labels.account_type')}
          </span>
          <div className="flex min-w-0 flex-col gap-1">
            <Status
              tone={membershipTone}
              data-testid="membership-lifecycle-status"
              data-lifecycle-status={isMembershipProfile ? membershipStatus : 'operator'}
              title={lifecycleDetail ?? undefined}
            >
              {t(`status.${isMembershipProfile ? membershipStatus : 'operator'}`)}
            </Status>
            {lifecycleDetail ? (
              <span
                className="max-w-[12rem] text-xs text-muted-foreground"
                data-testid="membership-lifecycle-status-detail"
              >
                {lifecycleDetail}
              </span>
            ) : null}
          </div>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">
            {t(isMembershipProfile ? 'labels.plan' : 'labels.role_scope')}
          </span>
          <span className="font-medium text-foreground">
            {isMembershipProfile
              ? subscription?.planId || t('labels.not_set')
              : getRoleLabel(tCommon, role)}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">{t('labels.period_end')}</span>
          <span className="font-medium text-foreground">
            {isMembershipProfile
              ? formatLastCoveredDay(
                  subscription?.currentPeriodEnd ?? null,
                  locale,
                  tCommon('none'),
                  subscription?.currentPeriodStart
                )
              : t('labels.not_applicable')}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">{t('labels.cancel_at_period_end')}</span>
          <span className="font-medium text-foreground">
            {isMembershipProfile ? cancellationStatus : t('labels.not_applicable')}
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <span className="text-muted-foreground">{t('labels.tenant_review')}</span>
          <span className="font-medium text-foreground">
            {tenantClassificationPending
              ? t('labels.tenant_review_pending')
              : t('labels.tenant_review_confirmed')}
          </span>
        </div>
        {currentTenantId ? (
          <div>
            <TenantClassificationControls
              userId={userId}
              currentTenantId={currentTenantId}
              tenantClassificationPending={tenantClassificationPending}
              canReassignTenant={canReassignTenant}
              tenantOptions={tenantOptions}
            />
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

function getLifecycleDetail(args: {
  locale: string;
  status: string;
  periodStart: Date | null;
  periodEnd: Date | null;
  gracePeriodEndsAt: Date | null;
  fallback: string;
  formatMessage: (key: 'active_in_grace' | 'scheduled_cancel', date: string) => string;
}): string | null {
  if (args.status === 'active_in_grace') {
    return args.formatMessage(
      'active_in_grace',
      formatPilotDate(args.gracePeriodEndsAt, args.locale, args.fallback)
    );
  }

  if (args.status === 'scheduled_cancel') {
    return args.formatMessage(
      'scheduled_cancel',
      formatLastCoveredDay(args.periodEnd, args.locale, args.fallback, args.periodStart)
    );
  }

  return null;
}
