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
import { ClipboardList, FileText, Gauge, History, LifeBuoy, Scale, TrendingUp } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, type ReactNode } from 'react';
import type { MemberCaseTurn } from './member-case-turn';
import { hasOfficeDeadlinePassed, MemberCaseTurnBox } from './member-case-turn-box';
import styles from './member-claim-detail.module.css';
import { MemberClaimEvidenceSection } from './MemberClaimEvidenceSection';
import { MemberClaimProgressSummary } from './MemberClaimProgressSummary';
import { MemberRecoveryDecisionCard } from './MemberRecoveryDecisionCard';
import {
  MEMBER_CLAIM_DETAIL_SECTION_IDS,
  MemberClaimDetailHeader,
} from './MemberClaimDetailHeader';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import { Button, Status } from '@interdomestik/ui';
import {
  MemberClaimSection,
  revealClaimSection,
  useClaimSectionArrival,
} from './member-claim-section';

interface MemberClaimDetailOpsPageProps {
  informationRequests?: ReactNode;
  hasSeenRequestEvidence?: boolean;
  turn: MemberCaseTurn;
  phase: ReactNode;
  hasPhaseLabel: boolean;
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
  hasSeenRequestEvidence,
  turn,
  phase,
  hasPhaseLabel,
}: Readonly<MemberClaimDetailOpsPageProps>) {
  const pageRef = useRef<HTMLDivElement>(null);
  useClaimSectionArrival(pageRef, MEMBER_CLAIM_DETAIL_SECTION_IDS.progress);
  const messagingSectionRef = useRef<HTMLElement | null>(null);
  const locale = useLocale();
  const t = useTranslations('claims');
  const notice =
    turn.kind === 'unread'
      ? t('informationRequests.retryRead')
      : turn.kind === 'lifecycle'
        ? undefined
        : t('memberCase.request.from');
  const tTrackingSla = useTranslations('claims-tracking.tracking.sla');
  const tAssurance = useTranslations('claims-tracking.tracking.assurance');
  const tContinuity = useTranslations('claims.detail.continuity');
  const translateTrackingLabel = useTrackingLabelTranslator();
  const lateRequest = turn.kind === 'member' && hasOfficeDeadlinePassed(turn.request.dueAt);
  const assuranceNotice =
    turn.kind === 'member' ? (
      <Status tone={lateRequest ? 'attention' : 'turn'}>
        {lateRequest ? t('memberCase.request.late') : tAssurance('state.member_action_required')}
      </Status>
    ) : undefined;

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

  const { secondary } = getClaimActions(claim, t);

  const handleAction = (id: string) => {
    if (id === 'message' && messagingSectionRef.current) {
      revealClaimSection(messagingSectionRef.current);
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
  function renderHelpSummary() {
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
    );
  }

  return (
    <div
      ref={pageRef}
      className={styles.page}
      data-testid="member-claim-detail-page"
      data-wp18-theme="member"
      data-density="calm"
    >
      <MemberClaimDetailHeader
        claimId={claim.id}
        phase={phase}
        airlineStatus={
          claim.status === 'submitted_to_airline' ? t('status.submitted_to_airline') : undefined
        }
        reference={claim.reference}
        nextStep={
          <MemberCaseTurnBox
            nextStep={claim.caseCompanionNextStep}
            turn={turn}
            hasPhaseLabel={hasPhaseLabel}
          />
        }
        requestId={turn.kind === 'member' ? turn.request.requestId : undefined}
        secondaryActions={secondaryActions}
        title={claim.title}
        uploadAction={uploadAction}
      />

      <MemberClaimSection
        label={tContinuity('progress')}
        icon={TrendingUp}
        notice={notice}
        summaryText={hasSeenRequestEvidence ? t('memberCase.request.seen') : undefined}
        alert={turn.kind === 'unread'}
        childErrorLabel={t('informationRequests.downloadError')}
      >
        <section
          id={MEMBER_CLAIM_DETAIL_SECTION_IDS.progress}
          aria-label={tContinuity('progress')}
          className="min-w-0 scroll-mt-24 space-y-6"
        >
          <MemberClaimProgressSummary
            latestUpdateDate={latestUpdateDate}
            hasPhaseLabel={hasPhaseLabel}
            progressSummary={claim.progressSummary}
          />
          {informationRequests}
        </section>
      </MemberClaimSection>

      <MemberClaimSection label={tAssurance('title')} icon={LifeBuoy} summaryText={assuranceNotice}>
        {renderHelpSummary()}
      </MemberClaimSection>

      <MemberCaseMessages
        claimId={claim.id}
        currentUser={currentUser}
        disclosure={{
          id: MEMBER_CLAIM_DETAIL_SECTION_IDS.messaging,
          label: tContinuity('messages'),
          sectionRef: messagingSectionRef,
        }}
      />

      <div className="min-w-0 space-y-4">
        {claim.recoveryDecision ? (
          <MemberClaimSection
            icon={Scale}
            label={t(
              `detail.recoveryDecision.${claim.recoveryDecision.status === 'accepted' ? 'acceptedTitle' : 'declinedTitle'}`
            )}
          >
            <MemberRecoveryDecisionCard
              decision={claim.recoveryDecision}
              supportHref={claim.memberTrustSummary.supportHref}
            />
          </MemberClaimSection>
        ) : null}

        {claim.matterAllowance ? (
          <MemberClaimSection label={t('detail.matterAllowance.title')} icon={Gauge}>
            <MemberClaimMatterAllowanceCard allowance={claim.matterAllowance} />
          </MemberClaimSection>
        ) : null}

        <MemberClaimSection label={t('detail.caseDetails')} icon={ClipboardList}>
          <MemberClaimFactsCard claim={claim} />
        </MemberClaimSection>

        <MemberClaimSection label={tContinuity('evidence')} icon={FileText}>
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
        </MemberClaimSection>
      </div>

      <div className={styles.history}>
        <MemberClaimSection label={tContinuity('history')} icon={History}>
          <aside
            id={MEMBER_CLAIM_DETAIL_SECTION_IDS.history}
            aria-label={tContinuity('history')}
            className="min-w-0 scroll-mt-24"
          >
            <MemberClaimTimeline events={opsEvents} />
          </aside>
        </MemberClaimSection>
      </div>
    </div>
  );
}
