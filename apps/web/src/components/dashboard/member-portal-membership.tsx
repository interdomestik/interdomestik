import type * as Member from '@interdomestik/domain-member';
import { MembershipCard } from '@interdomestik/ui';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';

import { actionBucket } from './member-new-case-path';
import { MemberPortalRegionBoundary as Boundary } from './member-portal-region-boundary';
import type { MemberPortalCopy } from './member-portal-runtime';

type Props = Readonly<{
  copy: MemberPortalCopy;
  locale: AppLocale;
  promise: Promise<Member.MemberPortalMembership | null>;
}>;

/** Green only while the membership runs without a reservation; the text always says the same. */
function tone({ bucket, grantsNewCaseAccess }: Member.MemberPortalMembership) {
  if (!grantsNewCaseAccess) return 'inactive';
  return bucket === 'active' || bucket === 'trialing' ? 'valid' : 'attention';
}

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
  const { warning } = copy.actions[actionBucket(membership)];
  return (
    <div data-testid="member-membership-access">
      <MembershipCard
        tone={tone(membership)}
        label={copy.navigation.membership}
        title={<span data-lifecycle-status={membership.bucket}>{statuses[membership.bucket]}</span>}
        detail={
          <span data-access={grantsNewCaseAccess ? 'allowed' : 'denied'}>
            {end &&
              `${end.getTime() < Date.now() ? periodEnded : periodEnds}: ${formatPilotDate(end, locale, '')}`}
            {warning && <span className="mt-2 block font-semibold">{warning}</span>}
          </span>
        }
        href="/member/membership"
        linkAs={Link}
      />
    </div>
  );
}
