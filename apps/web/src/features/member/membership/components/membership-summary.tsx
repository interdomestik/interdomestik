'use client';

import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import type { MemberCardSubscription } from '@/app/[locale]/(app)/member/membership/card/membership-card-subscription';
import type { getPublicPlanDisplay } from '@/components/pricing/pricing-table/plan-model';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { membershipStatusKey } from '@/lib/utils/membership-status';
import { Button, MembershipCard } from '@interdomestik/ui';
import { AlertCircle, CircleCheck, CircleMinus, Clock, Undo2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import styles from './membership-page.module.css';

type Summary = Pick<
  SubscriptionRecord,
  | 'cancelAtPeriodEnd'
  | 'coverageStatus'
  | 'currentPeriodEnd'
  | 'currentPeriodStart'
  | 'gracePeriodEndsAt'
  | 'grantsAccess'
  | 'provider'
  | 'sponsorCoverage'
> & {
  plan?: SubscriptionRecord['plan'];
  // The display normalizer also handles labels outside the stored subscription enum.
  status: string;
};

function summaryFacts(membership: Summary | undefined, proof: MemberCardSubscription | null) {
  const record = membership ?? proof;
  const access = membership ? membership.grantsAccess === true : proof !== null;
  const stored = membershipStatusKey(membership?.coverageStatus ?? record?.status);
  const end = record?.currentPeriodEnd ? new Date(record.currentPeriodEnd).getTime() : null;
  const ended = end !== null && end <= Date.now();
  const ongoing = stored === 'active' || stored === 'trialing';
  const pending = stored === 'pending' || stored === 'incomplete';
  let status = stored;
  if (!access && (stored === 'past_due' || (ongoing && ended))) status = 'expired';
  else if (!access && ongoing) status = 'unknown';
  const membershipTone = () => {
    if ((stored === 'past_due' && access) || pending) {
      return 'attention';
    }
    if (access) {
      return 'valid';
    }
    return 'inactive';
  };
  const tone = membershipTone();
  const graceUntil = access && stored === 'past_due' ? record?.gracePeriodEndsAt : null;
  const day =
    pending || status === 'unknown' || (status === 'canceled' && !ended)
      ? null
      : record?.currentPeriodEnd;
  return { status, tone, day, ended, graceUntil, start: record?.currentPeriodStart } as const;
}

type Props = Readonly<{
  membership?: Summary;
  proof?: MemberCardSubscription | null;
  memberName?: string | null;
  offer?: MembershipPlanDisplay;
  empty?: boolean;
  readFailed?: boolean;
}>;

export type MembershipPlanDisplay = Pick<
  ReturnType<typeof getPublicPlanDisplay>,
  'name' | 'price' | 'period'
>;

export function MembershipSummary({
  membership,
  proof = null,
  memberName,
  offer,
  empty = false,
  readFailed = false,
}: Props) {
  const t = useTranslations('claims.memberCase.membership');
  const tDunning = useTranslations('membership.dunning');
  const tPage = useTranslations('membership');
  const tStatus = useTranslations('common.membershipStatus');
  const portalError = useTranslations('common.portalError');
  const locale = useLocale();
  if (!membership && !proof && !empty && !readFailed) return null;

  const facts = summaryFacts(membership, proof);
  const displayedDay = facts.graceUntil
    ? formatPilotDate(facts.graceUntil, locale, '')
    : formatLastCoveredDay(facts.day, locale, '', facts.start);
  const coveredDayLabel = () => {
    if (facts.ended) {
      return 'ended';
    }
    return 'until';
  };
  const dayLabel = facts.graceUntil
    ? tDunning('grace_deadline_future_label')
    : t(coveredDayLabel());
  const planName = offer?.name ?? membership?.plan?.name;
  const tone = readFailed ? 'inactive' : facts.tone;
  const membershipSign = () => {
    if (readFailed) {
      return AlertCircle;
    }
    if (tone === 'valid') {
      return CircleCheck;
    }
    if (tone === 'attention') {
      return Clock;
    }
    return CircleMinus;
  };
  const Sign = membershipSign();

  const membershipPlan = () => {
    if (planName) {
      return (
        <span className="block font-semibold" data-testid="membership-summary-plan">
          {planName}
          {offer && !membership?.sponsorCoverage ? (
            <>
              {' '}
              · {offer.price} {offer.period}
            </>
          ) : null}
        </span>
      );
    }
    if (membership) {
      return <span>{tPage('overview.unknownPlan')}</span>;
    }
    return null;
  };
  return (
    <MembershipCard
      className={styles.card}
      tone={tone}
      label={t('title')}
      title={
        <>
          <span
            className={styles.status}
            data-testid="membership-summary-status"
            data-failed={readFailed || undefined}
          >
            <Sign aria-hidden="true" />
            {readFailed ? portalError('title') : tStatus(facts.status)}
          </span>
          {memberName ? <span className={styles.name}>{memberName}</span> : null}
        </>
      }
      detail={
        <>
          {membershipPlan()}
          {membership?.sponsorCoverage && (
            <span className="block" data-testid="membership-summary-sponsor">
              {tPage('ops.sponsor_coverage_label')}
            </span>
          )}
          {displayedDay && !readFailed ? (
            <span className={styles.day} data-testid="membership-last-covered-day">
              {dayLabel}: {displayedDay}
            </span>
          ) : null}
        </>
      }
    />
  );
}

export function MembershipRenewalNotice({ membership }: Readonly<{ membership?: Summary }>) {
  const t = useTranslations('claims.memberCase.membership');
  if (!membership?.grantsAccess || !membership.currentPeriodEnd) return null;
  const endsByItself =
    !membership.sponsorCoverage &&
    (Boolean(membership.cancelAtPeriodEnd) || membership.provider !== 'paddle');
  return (
    <p data-testid="membership-end-notice">
      {t('notice')} {endsByItself ? t('noRenewal') : null}
    </p>
  );
}

export function MembershipRenewalLink() {
  const t = useTranslations('membership.overview');
  return (
    <Button
      asChild
      className={`${styles.renewalLink} h-auto min-h-12 w-full whitespace-normal px-4 py-2 text-base`}
    >
      <Link href="/member/help" data-testid="membership-ask-office">
        <Undo2 className="shrink-0" aria-hidden="true" />
        <span className="min-w-0">{t('renewal')}</span>
      </Link>
    </Button>
  );
}
