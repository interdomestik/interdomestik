'use client';

import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import { Link } from '@/i18n/routing';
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
  | 'provider'
  | 'sponsorCoverage'
  | 'status'
>;

type State = Readonly<{ tone: 'valid' | 'attention' | 'inactive'; ended: boolean }>;

/** Green only for a membership that runs now; a period that is over is never shown as running. */
function membershipState(membership: Summary): State {
  const end = membership.currentPeriodEnd ? new Date(membership.currentPeriodEnd).getTime() : null;
  const ended = end !== null && end <= Date.now();
  const status = membership.coverageStatus ?? membership.status;
  if (ended) return { ended, tone: 'inactive' };
  if (status === 'active' || status === 'trialing') return { ended, tone: 'valid' };
  return { ended, tone: status === 'past_due' ? 'attention' : 'inactive' };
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

  const { ended, tone } = membershipState(membership);
  const day = formatLastCoveredDay(
    membership.currentPeriodEnd,
    locale,
    '',
    membership.currentPeriodStart
  );
  const status = membership.coverageStatus ?? membership.status;
  const runs = tone !== 'inactive' && day !== '';
  return (
    <div className="grid min-w-0 gap-4">
      {head}
      <MembershipCard
        tone={tone}
        label={t('title')}
        title={tStatus(membershipStatusKey(ended && tone === 'inactive' ? 'expired' : status))}
        detail={
          day ? (
            <span data-testid="membership-last-covered-day">
              {t(ended ? 'ended' : 'until')}: {day}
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
