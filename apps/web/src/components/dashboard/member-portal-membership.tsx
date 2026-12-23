import type * as Member from '@interdomestik/domain-member';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';

import { newCasePath } from './member-new-case-path';
import styles from './member-card.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';

type Props = Readonly<{
  canDraft: boolean;
  copy: MemberPortalCopy;
  locale: AppLocale;
  promise: Promise<Member.MemberPortalMembership | null>;
}>;

/** Green only while the membership runs without a reservation; the text always says the same. */
function tone({ bucket, grantsNewCaseAccess }: Member.MemberPortalMembership) {
  if (!grantsNewCaseAccess) return 'ended';
  return bucket === 'active' || bucket === 'trialing' ? 'active' : 'attention';
}

export async function PortalMembershipRegion({ canDraft, copy, locale, promise }: Props) {
  const membership = await promise.catch(() => null);
  const heading = copy.navigation.membership;
  // The region beside it carries the alert and the retry for this same read.
  if (!membership)
    return (
      <div className={styles.card} data-tone="ended">
        <h2>{heading}</h2>
        <p>{copy.home.membership_error}</p>
      </div>
    );

  const { membershipStatus: labels } = copy;
  const grantsAccess = membership.grantsNewCaseAccess;
  const linked = newCasePath(grantsAccess, canDraft) !== 'membership';
  return (
    <div className={styles.card} data-tone={tone(membership)}>
      <h2>
        {linked ? (
          <Link className={styles.cardLink} href="/member/membership">
            {heading}
            <ArrowRight aria-hidden="true" />
          </Link>
        ) : (
          heading
        )}
      </h2>
      <dl data-testid="member-membership-access">
        <div className={styles.cardStatus}>
          <dt className="sr-only">{labels.statusLabel}</dt>
          <dd data-lifecycle-status={membership.bucket}>{labels.statuses[membership.bucket]}</dd>
        </div>
        <div>
          <dt>{labels.accessLabel}</dt>
          <dd data-access={grantsAccess ? 'allowed' : 'denied'}>
            {grantsAccess ? labels.accessAllowed : labels.accessDenied}
          </dd>
        </div>
        {membership.currentPeriodEnd && (
          <div>
            <dt>{labels.currentPeriodEndLabel}</dt>
            <dd>{formatPilotDate(membership.currentPeriodEnd, locale, labels.unavailable)}</dd>
          </div>
        )}
      </dl>
    </div>
  );
}
