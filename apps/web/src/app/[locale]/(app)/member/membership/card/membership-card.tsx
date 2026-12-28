import { MemberHotlineNotice } from '@/components/member-page/member-hotline-notice';
import { MemberPage } from '@/components/member-page/member-page';
import { formatPilotDate } from '@/lib/utils/date';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';
import { Button, Card, MembershipCard as StandardCard, PageHead } from '@interdomestik/ui';
import { Phone } from 'lucide-react';
import Link from 'next/link';

import type { MemberCardSubscription } from './membership-card-subscription';

type TranslationFn = (key: string) => string;

interface MembershipCardProps {
  readonly locale: string;
  readonly memberName: string | null | undefined;
  readonly memberNumber: string;
  readonly memberSince: Date | string;
  readonly subscription: MemberCardSubscription;
  readonly memberLabel: string;
  readonly officePhone?: { href: `tel:${string}`; label: string };
  readonly t: TranslationFn;
}

export function MembershipCard({
  locale,
  memberName,
  memberNumber,
  memberSince,
  subscription,
  memberLabel,
  officePhone,
  t,
}: MembershipCardProps) {
  return (
    <MemberPage data-testid="member-membership-card-ready">
      <PageHead
        back={{ href: `/${locale}/member/membership`, label: t('back_to_membership') }}
        linkAs={Link}
        title={t('title')}
        description={t('description')}
      />

      <StandardCard
        tone={subscription.status === 'past_due' ? 'attention' : 'valid'}
        label={t('subtitle')}
        title={memberNumber}
        detail={
          <>
            <span className="block">Interdomestik Service Club</span>
            {/* The label and the name it stands for read as one line. */}
            <span className="block">
              <span>{memberLabel}</span> {memberName ? <span>{memberName}</span> : null}
            </span>
            <span className="block">{subscription.planId.toUpperCase()}</span>
          </>
        }
      />

      <Card>
        <dl className="divide-y divide-border px-5 py-2">
          <Fact label={t('member_since')} value={formatPilotDate(memberSince, locale, 'N/A')} />
          <Fact
            label={t('valid_thru')}
            value={formatLastCoveredDay(
              subscription.currentPeriodEnd,
              locale,
              'N/A',
              subscription.currentPeriodStart
            )}
          />
        </dl>
      </Card>

      <div className="grid min-w-0 gap-2.5">
        {officePhone ? (
          <Button asChild variant="outline" className="min-h-11 whitespace-normal px-3">
            <a href={officePhone.href}>
              <Phone aria-hidden="true" className="h-5 w-5 shrink-0" />
              {officePhone.label}
            </a>
          </Button>
        ) : null}
        <MemberHotlineNotice
          testId="member-card-hotline-disclaimer"
          title={t('hotline_disclaimer.title')}
          body={t('hotline_disclaimer.body')}
        />
      </div>
    </MemberPage>
  );
}

function Fact({ label, value }: { readonly label: string; readonly value: string }) {
  return (
    <div className="py-3">
      <dt className="type-small">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
