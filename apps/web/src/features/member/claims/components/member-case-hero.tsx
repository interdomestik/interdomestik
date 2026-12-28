'use client';

import { memberCaseHeroState } from './member-case-hero-state';
import { ChassisPhotoArt, DocumentRequestArt } from '@/components/dashboard/member-home-art';
import { asksForChassisPhoto, previewWords } from '@/components/dashboard/member-home-case';
import { Button } from '@interdomestik/ui';
import { focusInformationRequestCard } from './information-request-arrival';
import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import { formatPilotDate, formatPilotDateTime, formatPilotTime } from '@/lib/utils/date';
import { ArrowRight, Upload } from 'lucide-react';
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
  additional = false,
}: Readonly<{ claimId: string; requestId?: string; photo?: boolean; additional?: boolean }>) {
  const t = useTranslations();
  const documentLabel = additional
    ? 'claims.memberCase.request.addAnother'
    : 'claims.memberCase.case.addDocument';
  return (
    <MemberUploadLink
      className={`${DETAIL_BUTTON} w-full min-w-0 gap-[8px]`}
      claimId={claimId}
      requestId={requestId}
      size="xl"
      testId="member-claim-upload"
      variant={requestId && !additional ? 'default' : 'secondary'}
    >
      <span className="min-w-0">
        {t(photo ? 'dashboard.portal.home.add_photo' : documentLabel)}
      </span>
      <Upload
        aria-hidden="true"
        className="size-5 shrink-0"
        data-testid="member-claim-upload-icon"
      />
    </MemberUploadLink>
  );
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
  const memberTurn = useTranslations('dashboard.portal.member_turn');
  const locale = useLocale();
  const state = memberCaseHeroState(claim, turn);
  const memberRequest =
    turn.kind === 'member' && (state === 'you' || state === 'returned') ? turn.request : null;
  const officeTurn = turn.kind === 'office' && (state === 'office' || state === 'returned');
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
  const target =
    state === 'office' || officeTurn ? MEMBER_CLAIM_DETAIL_SECTION_IDS.progress : closedSection();
  let targetLabel = home('view_progress');
  if (state === 'resolved') targetLabel = copy('case.result');
  if (state === 'rejected') targetLabel = t('detail.continuity.evidence');

  function renderRequest(request: NonNullable<typeof memberRequest>) {
    return (
      <>
        <p data-testid="member-case-turn-what">
          {photo ? home('chassis_missing') : previewWords(request.requestedInformation, 12)}
        </p>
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
          <Button asChild size="xl" className={DETAIL_BUTTON}>
            <a
              href={`#information-request-${encodeURIComponent(request.requestId)}`}
              onClick={event => {
                const page = event.currentTarget.closest(
                  '[data-testid="member-claim-detail-page"]'
                );
                const card = Array.from(page?.querySelectorAll<HTMLElement>('[id]') ?? []).find(
                  element => element.id === `information-request-${request.requestId}`
                );
                if (card) {
                  event.preventDefault();
                  focusInformationRequestCard(card);
                }
              }}
            >
              {memberTurn('open_request')}
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </a>
          </Button>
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
          {officeTurn ? (
            <p data-testid="member-case-turn-what">{copy('phase.noAction')}</p>
          ) : (
            <MemberCaseTurnBox
              nextStep={claim.caseCompanionNextStep}
              turn={end || state === 'restricted' ? { kind: 'lifecycle' } : turn}
              hasPhaseLabel={hasPhaseLabel}
            />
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
              {targetLabel}
              <ArrowRight aria-hidden="true" className="size-4 shrink-0" />
            </a>
          )}
        </>
      )}
    </section>
  );
}
