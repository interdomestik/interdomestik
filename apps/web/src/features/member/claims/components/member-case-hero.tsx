'use client';

import { CASE_PHASES, casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { ChassisPhotoArt, DocumentRequestArt } from '@/components/dashboard/member-home-art';
import { asksForChassisPhoto, previewWords } from '@/components/dashboard/member-home-case';
import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import { formatPilotDate, formatPilotDateTime, formatPilotTime } from '@/lib/utils/date';
import { Upload } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { MemberClaimDetailOpsClaim } from './member-claim-detail-types';
import { DETAIL_BUTTON } from './member-claim-detail-styles';
import { MEMBER_CLAIM_DETAIL_SECTION_IDS } from './MemberClaimDetailHeader';
import { localizeMemberRecoveryPublicNote } from './member-recovery-public-note';
import { revealClaimSection } from './member-claim-section';
import type { MemberCaseTurn } from './member-case-turn';
import { hasOfficeDeadlinePassed, MemberCaseTurnBox } from './member-case-turn-box';
import styles from './member-claim-detail.module.css';

export function CaseDocumentLink({
  claimId,
  requestId,
  photo = false,
}: Readonly<{ claimId: string; requestId?: string; photo?: boolean }>) {
  const t = useTranslations('claims.memberCase.case');
  const home = useTranslations('dashboard.portal.home');
  return (
    <MemberUploadLink
      className={`${DETAIL_BUTTON} w-full min-w-0 gap-[8px]`}
      claimId={claimId}
      requestId={requestId}
      size="xl"
      testId="member-claim-upload"
      variant={requestId ? 'default' : 'secondary'}
    >
      <span className="min-w-0">{photo ? home('add_photo') : t('addDocument')}</span>
      <Upload
        aria-hidden="true"
        className="size-5 shrink-0"
        data-testid="member-claim-upload-icon"
      />
    </MemberUploadLink>
  );
}

export function memberCaseHeroState(
  claim: Pick<MemberClaimDetailOpsClaim, 'caseCompanionNextStep' | 'status' | 'timeline'>,
  turn: MemberCaseTurn
) {
  if (claim.caseCompanionNextStep.renderMode === 'erased') return 'restricted';
  if (claim.status === 'resolved' || claim.status === 'rejected') return claim.status;
  if (turn.kind === 'unread') return 'unread';
  const current = casePhaseFromStatus(claim.status);
  const latest = claim.timeline.find(event => event.isPublic && event.statusFrom !== null);
  const from = latest && casePhaseFromStatus(latest.statusFrom);
  if (
    current &&
    from &&
    latest?.statusTo === claim.status &&
    (CASE_PHASES[from].step ?? 0) > (CASE_PHASES[current].step ?? 0)
  )
    return 'returned';
  if (turn.kind === 'member') return 'you';
  if (turn.kind === 'office') return 'office';
  if (current === 'court') return 'court';
  if (claim.caseCompanionNextStep.owner === 'insurer') return 'other';
  return current === 'draft' ? 'draft' : 'office';
}

export function MemberCaseHero({
  claim,
  turn,
  hasPhaseLabel,
  canUpload,
}: Readonly<{
  claim: MemberClaimDetailOpsClaim;
  turn: MemberCaseTurn;
  hasPhaseLabel: boolean;
  canUpload: boolean;
}>) {
  const t = useTranslations('claims');
  const copy = useTranslations('claims.memberCase');
  const home = useTranslations('dashboard.portal.home');
  const locale = useLocale();
  const state = memberCaseHeroState(claim, turn);
  const memberRequest =
    turn.kind === 'member' && (state === 'you' || state === 'returned') ? turn.request : null;
  const officeRequest =
    turn.kind === 'office' && (state === 'office' || state === 'returned') ? turn.request : null;
  const explanation = memberRequest?.explanationForMember ?? officeRequest?.explanationForMember;
  const photo = memberRequest ? asksForChassisPhoto(memberRequest) : false;
  const headline = {
    you: copy('phase.you'),
    office: copy('phase.office'),
    court: copy('phase.court'),
    resolved: copy('phase.resolved'),
    rejected: copy('phase.rejected'),
    returned: copy('case.returned'),
    unread: copy('turn.unknown'),
    other: copy('turn.other'),
    draft: t('status.draft'),
    restricted: copy('next.label'),
  }[state];
  const end = state === 'resolved' || state === 'rejected';
  const publicNote =
    end || state === 'returned' || state === 'court'
      ? localizeMemberRecoveryPublicNote(claim.progressSummary.latestUpdateNote, t)
      : null;
  const closedSection = () => {
    if (state === 'resolved') {
      return MEMBER_CLAIM_DETAIL_SECTION_IDS.history;
    }
    if (state === 'rejected') {
      return MEMBER_CLAIM_DETAIL_SECTION_IDS.evidence;
    }
    return null;
  };
  const target = closedSection();

  function renderRequest(request: NonNullable<typeof memberRequest>) {
    return (
      <>
        <p data-testid="member-case-turn-what">
          {photo ? home('chassis_missing') : previewWords(request.requestedInformation, 12)}
        </p>
        {explanation && <p className="whitespace-pre-wrap">{explanation}</p>}
        <dl className={styles.deadline}>
          <div>
            <dt>{copy('case.yourDeadline')}</dt>
            <dd data-testid="member-case-turn-until">
              <time dateTime={request.dueAt}>
                {formatPilotTime(request.dueAt, '') === '23:59'
                  ? formatPilotDate(request.dueAt, locale, '')
                  : formatPilotDateTime(request.dueAt, locale, '')}
              </time>
            </dd>
          </div>
        </dl>
        {hasOfficeDeadlinePassed(request.dueAt) && (
          <p className="text-sm font-semibold">{copy('request.late')}</p>
        )}
        {canUpload && (
          <CaseDocumentLink claimId={claim.id} requestId={request.requestId} photo={photo} />
        )}
      </>
    );
  }

  return (
    <section className={styles.hero} data-state={state} data-testid="member-case-hero">
      <div className={styles.heroTitle}>
        <h2 data-testid="member-claim-turn">{headline}</h2>
        {photo ? <ChassisPhotoArt /> : <DocumentRequestArt />}
      </div>
      {memberRequest ? (
        renderRequest(memberRequest)
      ) : (
        <>
          {publicNote && <p>{previewWords(publicNote, 12)}</p>}
          <MemberCaseTurnBox
            nextStep={claim.caseCompanionNextStep}
            turn={end || state === 'restricted' ? { kind: 'lifecycle' } : turn}
            hasPhaseLabel={hasPhaseLabel}
          />
          {explanation && <p className="whitespace-pre-wrap">{explanation}</p>}
          {turn.kind === 'office' && (
            <>
              <p>{copy('phase.noAction')}</p>
              {officeRequest && <p>{copy('upload.toDocuments')}</p>}
            </>
          )}
          {target && (
            <a
              href={`#${target}`}
              className={`${DETAIL_BUTTON} inline-flex items-center text-primary underline`}
              onClick={event => {
                const section = event.currentTarget.ownerDocument.getElementById(target);
                if (section) revealClaimSection(section);
              }}
            >
              {state === 'resolved' ? copy('case.result') : t('detail.continuity.evidence')}
            </a>
          )}
        </>
      )}
    </section>
  );
}
