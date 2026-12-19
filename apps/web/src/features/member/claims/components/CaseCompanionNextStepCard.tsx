'use client';

import { formatPilotDateTime } from '@/lib/utils/date';
import { Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import type { CaseCompanionNextStep } from '@interdomestik/domain-claims';
import { useLocale, useTranslations } from 'next-intl';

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
  const ownerLabel = t(`owner.${nextStep.owner}`);
  const statusSentence = t(
    translationKey(nextStep.statusSentenceKey, 'claims-tracking.case_companion.')
  );
  const actionLabel = t(translationKey(nextStep.actionKey, 'claims-tracking.case_companion.'));
  const expectation =
    nextStep.nextStepDate !== null
      ? formatPilotDateTime(nextStep.nextStepDate, locale, t('dateUnavailableLabel'))
      : t(`awaiting_date.${nextStep.awaitingDateReason ?? 'case_team_review'}`);

  return (
    <Card
      data-testid="member-claim-case-companion-next-step"
      className="min-w-0 rounded-2xl [overflow-wrap:anywhere]"
    >
      <CardHeader className="p-3 pb-2 sm:p-6 sm:pb-3">
        <CardTitle className="text-lg font-bold leading-[1.35]">{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="p-3 pt-0 sm:p-6 sm:pt-0">
        <dl className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <dt className="text-sm text-muted-foreground">{t('ownerLabel')}</dt>
            <dd className="mt-1 font-semibold" data-testid="member-claim-next-step-owner">
              {ownerLabel}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t('statusLabel')}</dt>
            <dd className="mt-1 font-semibold" data-testid="member-claim-next-step-status">
              {statusSentence}
            </dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t('expectationLabel')}</dt>
            <dd className="mt-1 font-semibold" data-testid="member-claim-next-step-expectation">
              {expectation}
            </dd>
          </div>
        </dl>
        <p
          className="mt-4 rounded-xl bg-[hsl(var(--info-soft))] p-3 font-semibold leading-relaxed text-[hsl(var(--info-soft-foreground))]"
          data-testid="member-claim-next-step-action"
        >
          {actionLabel}
        </p>
      </CardContent>
    </Card>
  );
}

export type { SerializedCaseCompanionNextStep };
