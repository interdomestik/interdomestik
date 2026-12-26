'use client';

import { formatPilotDateTime } from '@/lib/utils/date';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { useLocale, useTranslations } from 'next-intl';

import {
  CaseCompanionNextStepCard,
  type SerializedCaseCompanionNextStep,
} from './CaseCompanionNextStepCard';
import type { MemberCaseTurn } from './member-case-turn';
import { MemberNextStep } from './member-next-step';

export function hasOfficeDeadlinePassed(dueAt: string) {
  return Date.parse(dueAt) < Date.now();
}

/** The stored date of the office's request, never a calculated one; a passed date says so. */
export function OfficeDeadline({ dueAt }: Readonly<{ dueAt: string }>) {
  const t = useTranslations('claims.memberCase.request');
  const locale = useLocale();
  const late = hasOfficeDeadlinePassed(dueAt);
  return (
    <>
      <time dateTime={dueAt}>{formatPilotDateTime(dueAt, locale, '')}</time>, {t('deadline')}
      {late ? <span className="mt-1 block">{t('late')}</span> : null}
    </>
  );
}

/** What the member is asked for: the words of the office, then why it asks. */
export function RequestedDocument({
  request,
}: Readonly<{
  request: Pick<PublicInformationRequest, 'requestedInformation' | 'explanationForMember'>;
}>) {
  return (
    <>
      {request.requestedInformation}
      <span className="mt-1 block text-[0.9375rem] font-normal">
        {request.explanationForMember}
      </span>
    </>
  );
}

export function MemberCaseTurnBox({
  nextStep,
  turn,
  hasPhaseLabel,
}: Readonly<{
  nextStep: SerializedCaseCompanionNextStep;
  turn: MemberCaseTurn;
  hasPhaseLabel: boolean;
}>) {
  const t = useTranslations('claims.memberCase');
  if (turn.kind === 'lifecycle') {
    return <CaseCompanionNextStepCard nextStep={nextStep} hasPhaseLabel={hasPhaseLabel} />;
  }

  let what: React.ReactNode = t('request.unread');
  let until: React.ReactNode = t('request.unreadUntil');
  if (turn.kind === 'member') {
    what = turn.request.requestedInformation;
    until = <OfficeDeadline dueAt={turn.request.dueAt} />;
  } else if (turn.kind === 'office') {
    what = t('request.officeReviews');
    until = t('request.officeHours');
  }
  return (
    <MemberNextStep
      label={t('next.label')}
      testId={`member-case-turn-${turn.kind}`}
      facts={[
        { term: t('next.what'), value: what, testId: 'member-case-turn-what' },
        { term: t('next.until'), value: until, testId: 'member-case-turn-until' },
      ]}
    />
  );
}
