import type * as Member from '@interdomestik/domain-member';
import { MembershipCard } from '@interdomestik/ui';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatLastCoveredDay } from '@/lib/utils/last-covered-day';

import { actionBucket } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalCopy } from './member-portal-runtime';
import { membershipTone } from './membership-tone';

type Props = Readonly<{
  copy: MemberPortalCopy;
  locale: AppLocale;
  promise: Promise<Member.MemberPortalMembership | null>;
}>;

export async function PortalMembershipRegion({ copy, locale, promise }: Props) {
  const membership = await promise.catch(() => null);
  const { periodEnded, periodEnds, retry, statuses } = copy.membershipStatus;
  if (!membership)
    return (
      <Boundary
        copy={{ error: copy.home.membership_error, loading: '' }}
        headingLevel={3}
        kept={copy.home.kept}
        locale={locale}
        retry={retry}
        state="error"
      />
    );

  const { currentPeriodEnd: end, grantsNewCaseAccess } = membership;
  // A period that is over reads like no membership, whatever the stored status still says.
  const bucket = actionBucket(membership);
  const { warning } = copy.actions[bucket];
  return (
    <div data-testid="member-membership-access">
      <MembershipCard
        tone={membershipTone(membership)}
        label={copy.navigation.membership}
        title={<span data-lifecycle-status={membership.bucket}>{statuses[bucket]}</span>}
        detail={
          <span data-access={grantsNewCaseAccess ? 'allowed' : 'denied'}>
            {end &&
              `${end.getTime() < Date.now() ? periodEnded : periodEnds}: ${formatLastCoveredDay(end, locale, '', membership.currentPeriodStart)}`}
            {warning && <span className="mt-2 block font-semibold">{warning}</span>}
          </span>
        }
        href="/member/membership"
        linkAs={Link}
      />
    </div>
  );
}
