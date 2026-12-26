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
  hasPhaseLabel,
}: Readonly<{ nextStep: SerializedCaseCompanionNextStep; hasPhaseLabel: boolean }>) {
  const locale = useLocale();
  const phaseCopy = useTranslations('claims.memberCase.phase');
  const t = useTranslations('claims-tracking.case_companion');
  const statusKey = translationKey(nextStep.statusSentenceKey, 'claims-tracking.case_companion.');
  // A numbered phase cannot say which external party the case is waiting on.
  const showContext =
    !hasPhaseLabel ||
    nextStep.renderMode === 'erased' ||
    nextStep.owner === 'insurer' ||
    nextStep.owner === 'court';
  const actionKey = translationKey(nextStep.actionKey, 'claims-tracking.case_companion.');
  const actionLabel =
    actionKey === 'action.no_action' && nextStep.renderMode === 'standard'
      ? phaseCopy('noAction')
      : t(actionKey);
  const expectation =
    nextStep.nextStepDate !== null
      ? formatPilotDateTime(nextStep.nextStepDate, locale, t('dateUnavailableLabel'))
      : t(`awaiting_date.${nextStep.awaitingDateReason ?? 'case_team_review'}`);

  return (
    <MemberNextStep
      label={t('title')}
      testId="member-claim-case-companion-next-step"
      facts={[
        ...(showContext
          ? [
              {
                term: t('statusLabel'),
                value: t(statusKey),
                testId: 'member-claim-next-step-status',
              },
            ]
          : []),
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
