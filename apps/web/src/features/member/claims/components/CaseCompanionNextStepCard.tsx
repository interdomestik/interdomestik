'use client';

import { formatPilotDateTime } from '@/lib/utils/date';
import type { CaseCompanionNextStep } from '@interdomestik/domain-claims';
import { useLocale, useTranslations } from 'next-intl';

import { MemberNextStep } from './member-next-step';

type SerializedCaseCompanionNextStep = Omit<CaseCompanionNextStep, 'nextStepDate'> & {
  nextStepDate: CaseCompanionNextStep['nextStepDate'] | string;
};

function translationKey(value: string, prefix: string): string {
  return value.startsWith(prefix) ? value.replace(prefix, '') : value;
}

export function CaseCompanionNextStepCard({
  nextStep,
}: Readonly<{ nextStep: SerializedCaseCompanionNextStep }>) {
  const locale = useLocale();
  const t = useTranslations('claims-tracking.case_companion');
  // Nobody acts on a finished case, whoever closed it.
  const finished =
    nextStep.nextStepDate !== null || nextStep.awaitingDateReason === 'outcome_recorded';
  const ownerLabel = t(finished ? 'owner.none' : `owner.${nextStep.owner}`);
  const statusSentence = t(
    translationKey(nextStep.statusSentenceKey, 'claims-tracking.case_companion.')
  );
  const actionLabel = t(translationKey(nextStep.actionKey, 'claims-tracking.case_companion.'));
  const expectation =
    nextStep.nextStepDate !== null
      ? formatPilotDateTime(nextStep.nextStepDate, locale, t('dateUnavailableLabel'))
      : t(`awaiting_date.${nextStep.awaitingDateReason ?? 'case_team_review'}`);

  return (
    <MemberNextStep
      label={t('title')}
      testId="member-claim-case-companion-next-step"
      facts={[
        { term: t('ownerLabel'), value: ownerLabel, testId: 'member-claim-next-step-owner' },
        { term: t('statusLabel'), value: statusSentence, testId: 'member-claim-next-step-status' },
        {
          // A stored date belongs to a finished case: the day of its last update, not a deadline.
          term: t(nextStep.nextStepDate === null ? 'expectationLabel' : 'finishedLabel'),
          value: expectation,
          testId: 'member-claim-next-step-expectation',
        },
      ]}
      note={actionLabel}
      noteTestId="member-claim-next-step-action"
    />
  );
}

export type { SerializedCaseCompanionNextStep };
