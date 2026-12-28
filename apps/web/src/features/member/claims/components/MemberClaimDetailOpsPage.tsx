'use client';

import { Link } from '@/i18n/routing';
import { MemberCaseMessages } from './member-case-messages';
import { localizeMemberRecoveryPublicNote } from './member-recovery-public-note';
import { getClaimActions, toOpsTimelineEvents } from '@/components/ops/adapters/claims';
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
import { hasOfficeDeadlinePassed } from './member-case-turn-box';
import styles from './member-claim-detail.module.css';
import { MemberClaimEvidenceSection } from './MemberClaimEvidenceSection';
import { MemberClaimProgressSummary } from './MemberClaimProgressSummary';
import { MemberRecoveryDecisionCard } from './MemberRecoveryDecisionCard';
import {
  MEMBER_CLAIM_DETAIL_SECTION_IDS,
  MemberClaimDetailHeader,
} from './MemberClaimDetailHeader';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import { CaseDocumentLink, MemberCaseHero, memberCaseHeroState } from './member-case-hero';
import { Button, Status } from '@interdomestik/ui';
import {
  MemberClaimSection,
  revealClaimSection,
  useClaimSectionArrival,
} from './member-claim-section';

interface MemberClaimDetailOpsPageProps {
  informationRequests?: ReactNode;
  informationRequestUploads?: ReactNode;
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
  informationRequestUploads,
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
  const infoTitle = () => {
    if (turn.kind === 'unread') {
      return t('informationRequests.retryRead');
    }
    if (turn.kind === 'lifecycle') {
      return undefined;
    }
    return t('memberCase.request.from');
  };
  const notice = infoTitle();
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

  const uploadAction = secondary.find(action => action.id === 'upload');
  const canUpload = Boolean(uploadAction && uploadAction.visible !== false);
  const messageAction = secondary.find(
    action => action.id === 'message' && action.visible !== false
  );
  const heroState = memberCaseHeroState(claim, turn);
  const requestLinksFromHero =
    turn.kind === 'member' && (heroState === 'you' || heroState === 'returned');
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
        title={claim.title}
        phase={phase}
        nextStep={
          <MemberCaseHero
            claim={claim}
            turn={turn}
            hasPhaseLabel={hasPhaseLabel}
            canUpload={canUpload}
          />
        }
      />

      <div className={styles.history}>
        <MemberClaimSection label={t('memberCase.case.history')} icon={History}>
          <aside
            id={MEMBER_CLAIM_DETAIL_SECTION_IDS.history}
            aria-label={tContinuity('history')}
            className="min-w-0 scroll-mt-24"
            tabIndex={-1}
          >
            {claim.reference && (
              <dl className={styles.reference}>
                <dt>{tContinuity('referenceLabel')}</dt>
                <dd data-testid="member-claim-reference">{claim.reference}</dd>
              </dl>
            )}
            <MemberClaimTimeline events={opsEvents} />
          </aside>
        </MemberClaimSection>
      </div>

      <div className={styles.other}>
        <MemberClaimSection
          label={tContinuity('progress')}
          icon={TrendingUp}
          notice={lateRequest ? t('memberCase.case.deadlinePassed') : notice}
          summaryText={hasSeenRequestEvidence ? t('memberCase.request.seen') : undefined}
          alert={turn.kind === 'unread' || lateRequest}
          visibleNotice={turn.kind === 'unread' || lateRequest}
          childErrorLabel={t('informationRequests.downloadError')}
        >
          <section
            id={MEMBER_CLAIM_DETAIL_SECTION_IDS.progress}
            aria-label={tContinuity('progress')}
            className="min-w-0 scroll-mt-24 space-y-6"
            tabIndex={-1}
          >
            <MemberClaimProgressSummary
              latestUpdateDate={latestUpdateDate}
              hasPhaseLabel={hasPhaseLabel}
              progressSummary={claim.progressSummary}
            />
            {claim.status === 'submitted_to_airline' && <p>{t('status.submitted_to_airline')}</p>}
            {informationRequests}
          </section>
        </MemberClaimSection>

        <MemberClaimSection
          label={tAssurance('title')}
          icon={LifeBuoy}
          summaryText={assuranceNotice}
        >
          <MemberClaimHelpSummary claim={claim} latestUpdateDate={latestUpdateDate} />
          {messageAction && (
            <Button
              className="min-h-11 min-w-11 whitespace-normal"
              type="button"
              onClick={() => handleAction(messageAction.id)}
              variant="outline"
            >
              {messageAction.label}
            </Button>
          )}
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
            <Link href="/member" data-slot="page-head-back">
              {tContinuity('backToWorkspace')}
            </Link>
            <MemberClaimFactsCard claim={claim} />
          </MemberClaimSection>

          <MemberClaimSection label={tContinuity('evidence')} icon={FileText}>
            <section
              id={MEMBER_CLAIM_DETAIL_SECTION_IDS.evidence}
              aria-label={tContinuity('evidence')}
              className="min-w-0 scroll-mt-24"
              tabIndex={-1}
            >
              {informationRequestUploads}
              {canUpload && turn.kind === 'member' && !requestLinksFromHero && (
                <CaseDocumentLink
                  claimId={claim.id}
                  requestId={turn.kind === 'member' ? turn.request.requestId : undefined}
                />
              )}
              <MemberClaimEvidenceSection
                claimId={claim.id}
                documents={claim.documents}
                vaultConsentDisplay={claim.vaultConsentDisplay}
              />
            </section>
          </MemberClaimSection>
        </div>
      </div>
    </div>
  );
}
