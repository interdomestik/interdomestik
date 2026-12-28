import { Link } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { LifeBuoy } from 'lucide-react';
import { useTranslations } from 'next-intl';
import {
  DETAIL_CARD,
  DETAIL_DIVIDER,
  DETAIL_HEADING,
  DETAIL_TERM,
} from './member-claim-detail-styles';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';

interface MemberClaimHelpSummaryProps {
  claim: MemberClaimDetailOpsClaim;
  latestUpdateDate: string;
}

export function MemberClaimHelpSummary({
  claim,
  latestUpdateDate,
}: Readonly<MemberClaimHelpSummaryProps>) {
  const tTrackingSla = useTranslations('claims-tracking.tracking.sla');
  const tAssurance = useTranslations('claims-tracking.tracking.assurance');
  const translateAssurance = (labelKey: string) => {
    if (!labelKey.startsWith('claims-tracking.tracking.assurance.')) {
      return labelKey;
    }

    return tAssurance(labelKey.replace('claims-tracking.tracking.assurance.', ''));
  };

  const hasMemberSlaStatus = claim.slaPhase === 'incomplete' || claim.slaPhase === 'running';
  // Status alone cannot establish an outstanding member duty, so the verification status must not
  // reuse the "waiting for your information" phase copy reserved for confirmed member tasks.
  const memberSlaCopyKey =
    claim.status === 'verification' && claim.slaPhase === 'incomplete'
      ? ('verification' as const)
      : claim.slaPhase;
  return (
    <div className={`${DETAIL_CARD} grid gap-5`} data-testid="member-claim-help-summary">
      {hasMemberSlaStatus ? (
        <div className="space-y-2" data-testid="member-claim-sla-status">
          <h2 className={DETAIL_HEADING}>{tTrackingSla('title')}</h2>
          <p className="text-sm font-medium leading-6" data-testid="member-claim-sla-status-phase">
            {tTrackingSla(memberSlaCopyKey)}
          </p>
        </div>
      ) : null}

      <div
        className={`space-y-5 ${hasMemberSlaStatus ? DETAIL_DIVIDER : ''}`}
        data-testid="member-claim-trust-sla-panel"
      >
        <h2 className={DETAIL_HEADING}>{translateAssurance(claim.memberTrustSummary.titleKey)}</h2>
        <dl className="grid min-w-0 gap-4 text-sm md:grid-cols-2">
          <div className="min-w-0 space-y-1">
            <dt className={DETAIL_TERM}>{tAssurance('stateLabel')}</dt>
            <dd className="font-semibold" data-testid="member-claim-trust-sla-state">
              {translateAssurance(claim.memberTrustSummary.stateLabelKey)}
            </dd>
          </div>
          <div className="min-w-0 space-y-1">
            <dt className={DETAIL_TERM}>{tAssurance('latestUpdateLabel')}</dt>
            <dd className="font-semibold" data-testid="member-claim-trust-sla-latest">
              {latestUpdateDate}
            </dd>
          </div>
        </dl>
        <p className="max-w-prose text-sm leading-6" data-testid="member-claim-trust-sla-body">
          {translateAssurance(claim.memberTrustSummary.bodyKey)}
        </p>
        <div className={`${DETAIL_DIVIDER} flex min-w-0 flex-wrap items-center gap-3`}>
          <p className={DETAIL_TERM}>{tAssurance('supportLabel')}</p>
          <Button asChild variant="outline">
            <Link
              data-testid="member-claim-trust-sla-support-link"
              href={claim.memberTrustSummary.supportHref}
            >
              <LifeBuoy aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0">{tAssurance('supportCta')}</span>
            </Link>
          </Button>
        </div>
      </div>
    </div>
  );
}
