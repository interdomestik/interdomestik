'use client';

import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { membershipStatusKey } from '@/lib/utils/membership-status';
import { Button, MembershipCard, PageHead } from '@interdomestik/ui';
import { ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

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
  | 'status'
>;

type State = Readonly<{
  tone: 'valid' | 'attention' | 'inactive';
  ended: boolean;
  /** The stored end of the grace period while it still keeps the membership open. */
  graceUntil: Date | null;
}>;

/** Whether it runs is the domain's answer (`grantsAccess`); here it only gets its colour and date. */
function membershipState(membership: Summary): State {
  const end = membership.currentPeriodEnd ? new Date(membership.currentPeriodEnd).getTime() : null;
  const ended = end !== null && end <= Date.now();
  if (!membership.grantsAccess) return { ended, tone: 'inactive', graceUntil: null };
  if (membership.status !== 'past_due') return { ended, tone: 'valid', graceUntil: null };
  return { ended: false, tone: 'attention', graceUntil: membership.gracePeriodEndsAt };
}

/**
 * A card payment that Paddle still repeats does renew by itself, and a company decides about its
 * own programme: there the page does not say "it does not renew".
 */
function endsByItself({ cancelAtPeriodEnd, provider, sponsorCoverage }: Summary): boolean {
  return !sponsorCoverage && (Boolean(cancelAtPeriodEnd) || provider !== 'paddle');
}

/** The head of the membership page: the state, the last covered day and what happens before it. */
export function MembershipSummary({ membership }: Readonly<{ membership: Summary | undefined }>) {
  const t = useTranslations('claims.memberCase.membership');
  const tNav = useTranslations('dashboard.member_assistance.bottomNav');
  const tDunning = useTranslations('membership.dunning');
  const tPage = useTranslations('membership.page');
  const tStatus = useTranslations('common.membershipStatus');
  const locale = useLocale();
  const back = { href: '/member', label: tNav('home') };
  const head = (
    <PageHead
      back={back}
      description={tPage('description')}
      linkAs={Link}
      title={tPage('title')}
      titleId="member-membership-title"
    />
  );
  if (!membership) return head;

  const { ended, tone, graceUntil } = membershipState(membership);
  const day = graceUntil
    ? formatPilotDate(graceUntil, locale, '')
    : formatLastCoveredDay(membership.currentPeriodEnd, locale, '', membership.currentPeriodStart);
  let dayLabel = t(ended ? 'ended' : 'until');
  if (graceUntil) dayLabel = tDunning('grace_deadline_future_label');
  const status = membership.coverageStatus ?? membership.status;
  const expired = tone === 'inactive' && (ended || status === 'past_due');
  const runs = tone !== 'inactive' && day !== '';
  return (
    <div className="grid min-w-0 gap-4">
      {head}
      <MembershipCard
        tone={tone}
        label={t('title')}
        title={tStatus(membershipStatusKey(expired ? 'expired' : status))}
        detail={
          day ? (
            <span data-testid="membership-last-covered-day">
              {dayLabel}: {day}
            </span>
          ) : undefined
        }
      />
      {runs ? (
        <p data-testid="membership-end-notice">
          {t('notice')} {endsByItself(membership) ? t('noRenewal') : null}
        </p>
      ) : null}
      <Button asChild size="xl" className="gap-2.5 min-[900px]:justify-self-start">
        <Link href="/member/help" data-testid="membership-ask-office">
          {t('askOffice')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
    </div>
  );
}
