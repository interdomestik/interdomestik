'use client';

import { MemberCaseMessages } from './member-case-messages';
import { localizeMemberRecoveryPublicNote } from './member-recovery-public-note';
import {
  getClaimActions,
  OpsActionConfig,
  toOpsTimelineEvents,
} from '@/components/ops/adapters/claims';
import { useTrackingLabelTranslator } from '@/features/claims/tracking/components/useTrackingLabelTranslator';
import { formatPilotDateTime } from '@/lib/utils/date';
import { MemberClaimFactsCard } from './member-claim-facts-card';
import { MemberClaimMatterAllowanceCard } from './member-claim-matter-allowance-card';
import { MemberClaimHelpSummary } from './member-claim-help-summary';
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
import { Status } from '@interdomestik/ui';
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
        <MemberClaimHelpSummary claim={claim} latestUpdateDate={latestUpdateDate} />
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
