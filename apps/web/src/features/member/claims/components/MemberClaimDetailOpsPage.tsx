'use client';

import { MemberCaseMessages } from './member-case-messages';
import { localizeMemberRecoveryPublicNote } from './member-recovery-public-note';
import {
  getClaimActions,
  OpsActionConfig,
  toOpsTimelineEvents,
} from '@/components/ops/adapters/claims';
import { useTrackingLabelTranslator } from '@/features/claims/tracking/components/useTrackingLabelTranslator';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import { MemberClaimFactsCard } from './member-claim-facts-card';
import { MemberClaimMatterAllowanceCard } from './member-claim-matter-allowance-card';
import {
  DETAIL_CARD,
  DETAIL_DIVIDER,
  DETAIL_HEADING,
  DETAIL_TERM,
} from './member-claim-detail-styles';
import { MemberClaimTimeline } from './member-claim-timeline';
import { LifeBuoy } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import { memberCaseTurnStatus, resolveMemberCaseTurn } from './member-case-turn';
import { MemberCaseTurnBox } from './member-case-turn-box';
import styles from './member-claim-detail.module.css';
import { MemberClaimEvidenceSection } from './MemberClaimEvidenceSection';
import { MemberClaimProgressSummary } from './MemberClaimProgressSummary';
import { MemberRecoveryDecisionCard } from './MemberRecoveryDecisionCard';
import {
  MEMBER_CLAIM_DETAIL_SECTION_IDS,
  MemberClaimDetailHeader,
} from './MemberClaimDetailHeader';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Button } from '@interdomestik/ui';

interface MemberClaimDetailOpsPageProps {
  informationRequests?: ReactNode;
  phase?: ReactNode;
  /** The office's requests as read for this page; null when the read failed. */
  requests?: readonly PublicInformationRequest[] | null;
  claim: MemberClaimDetailOpsClaim;
  currentUser: {
    id: string;
    name: string;
    image: string | null;
    role: string;
  };
}

export function MemberClaimDetailOpsPage({
  claim,
  currentUser,
  informationRequests,
  phase,
  requests = [],
}: Readonly<MemberClaimDetailOpsPageProps>) {
  const messagingSectionRef = useRef<HTMLElement | null>(null);
  const locale = useLocale();
  const t = useTranslations('claims');
  const tTurn = useTranslations('claims.memberCase.turn');
  const tTrackingSla = useTranslations('claims-tracking.tracking.sla');
  const tAssurance = useTranslations('claims-tracking.tracking.assurance');
  const tClaimStatus = useTranslations('claims.status');
  const tContinuity = useTranslations('claims.detail.continuity');
  const translateTrackingLabel = useTrackingLabelTranslator();

  const translateAssurance = (labelKey: string) => {
    if (!labelKey.startsWith('claims-tracking.tracking.assurance.')) {
      return labelKey;
    }

    return tAssurance(labelKey.replace('claims-tracking.tracking.assurance.', ''));
  };
  const opsEvents = toOpsTimelineEvents(claim.timeline).map(e => ({
    ...e,
    title: translateTrackingLabel(e.title),
    description: localizeMemberRecoveryPublicNote(e.description, t) ?? undefined,
  }));

  const localizedStatusLabel = (() => {
    try {
      return tClaimStatus(claim.status as never);
    } catch {
      return claim.status.replace(/_/g, ' ').toUpperCase();
    }
  })();

  const { secondary } = getClaimActions(claim, t);

  const handleAction = (id: string) => {
    if (id === 'message') {
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      messagingSectionRef.current?.scrollIntoView({
        behavior: reduceMotion ? 'auto' : 'smooth',
        block: 'start',
      });
      messagingSectionRef.current?.focus();
    }
  };

  const mapAction = (config: OpsActionConfig) => ({
    ...config,
    onClick: () => handleAction(config.id),
  });
  const uploadAction = secondary.find(action => action.id === 'upload');
  const secondaryActions = secondary.filter(action => action.id !== 'upload').map(mapAction);
  const latestUpdateDate = formatPilotDateTime(
    claim.progressSummary.latestUpdateAt,
    locale,
    String(claim.progressSummary.latestUpdateAt)
  );
  const turn = resolveMemberCaseTurn(requests);
  const turnStatus = memberCaseTurnStatus(turn, claim.caseCompanionNextStep);
  const hasMemberSlaStatus = claim.slaPhase === 'incomplete' || claim.slaPhase === 'running';
  // Status alone cannot establish an outstanding member duty, so the verification status must not
  // reuse the "waiting for your information" phase copy reserved for confirmed member tasks.
  const memberSlaCopyKey =
    claim.status === 'verification' && claim.slaPhase === 'incomplete'
      ? ('verification' as const)
      : claim.slaPhase;

  return (
    <div
      className={styles.page}
      data-testid="member-claim-detail-page"
      data-wp18-theme="member"
      data-density="calm"
    >
      <MemberClaimDetailHeader
        claimId={claim.id}
        localizedStatusLabel={localizedStatusLabel}
        phase={phase}
        reference={claim.reference}
        turn={{ label: tTurn(turnStatus.label), tone: turnStatus.tone }}
        nextStep={<MemberCaseTurnBox nextStep={claim.caseCompanionNextStep} turn={turn} />}
        requestId={turn.kind === 'member' ? turn.request.requestId : undefined}
        secondaryActions={secondaryActions}
        title={claim.title}
        uploadAction={uploadAction}
      />

      {/* Task-first: public progress, then any authoritative request. */}
      <section
        id={MEMBER_CLAIM_DETAIL_SECTION_IDS.progress}
        aria-label={tContinuity('progress')}
        className="min-w-0 scroll-mt-24 space-y-6"
      >
        <MemberClaimProgressSummary
          latestUpdateDate={latestUpdateDate}
          progressSummary={claim.progressSummary}
        />
        {informationRequests}
      </section>

      {/* Help and handling summary stay visible before secondary case content. */}
      <div className={`${DETAIL_CARD} grid gap-5`} data-testid="member-claim-help-summary">
        {hasMemberSlaStatus ? (
          <div className="space-y-2" data-testid="member-claim-sla-status">
            <h2 className={DETAIL_HEADING}>{tTrackingSla('title')}</h2>
            <p
              className="text-sm font-medium leading-6"
              data-testid="member-claim-sla-status-phase"
            >
              {tTrackingSla(memberSlaCopyKey)}
            </p>
          </div>
        ) : null}

        <div
          className={`space-y-5 ${hasMemberSlaStatus ? DETAIL_DIVIDER : ''}`}
          data-testid="member-claim-trust-sla-panel"
        >
          <h2 className={DETAIL_HEADING}>
            {translateAssurance(claim.memberTrustSummary.titleKey)}
          </h2>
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

      <section
        ref={messagingSectionRef}
        id={MEMBER_CLAIM_DETAIL_SECTION_IDS.messaging}
        aria-label={tContinuity('messages')}
        className="min-w-0 scroll-mt-24"
        data-testid="member-claim-detail-messaging"
        tabIndex={-1}
      >
        <MemberCaseMessages claimId={claim.id} currentUser={currentUser} />
      </section>

      {/* Reference content after the member tasks; the history stands beside it on a computer. */}
      <div className="min-w-0 space-y-6">
        {claim.recoveryDecision ? (
          <MemberRecoveryDecisionCard
            decision={claim.recoveryDecision}
            supportHref={claim.memberTrustSummary.supportHref}
          />
        ) : null}

        {claim.matterAllowance ? (
          <MemberClaimMatterAllowanceCard allowance={claim.matterAllowance} />
        ) : null}

        {claim.description || claim.amount ? <MemberClaimFactsCard claim={claim} /> : null}

        <section
          id={MEMBER_CLAIM_DETAIL_SECTION_IDS.evidence}
          aria-label={tContinuity('evidence')}
          className="min-w-0 scroll-mt-24"
        >
          <MemberClaimEvidenceSection
            claimId={claim.id}
            documents={claim.documents}
            vaultConsentDisplay={claim.vaultConsentDisplay}
          />
        </section>
      </div>

      <aside
        id={MEMBER_CLAIM_DETAIL_SECTION_IDS.history}
        aria-label={tContinuity('history')}
        className={`min-w-0 scroll-mt-24 ${styles.history}`}
      >
        <MemberClaimTimeline events={opsEvents} />
      </aside>
    </div>
  );
}
