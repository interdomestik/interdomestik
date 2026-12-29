'use client';

import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { formatPilotDate, formatPilotTime } from '@/lib/utils/date';
import { ChevronRight, Upload } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { hasOfficeDeadlinePassed, OfficeDeadline, RequestedDocument } from './member-case-turn-box';
import { MemberNextStep } from './member-next-step';

type PendingRequest = Pick<
  PublicInformationRequest,
  'requestId' | 'requestedInformation' | 'explanationForMember' | 'dueAt'
>;

export function MemberPendingDocument({
  claimId,
  request,
  testId,
}: Readonly<{ claimId: string; request: PendingRequest; testId: string }>) {
  const t = useTranslations('claims.memberCase');
  const locale = useLocale();
  return (
    <div className="min-w-0 space-y-2">
      <MemberNextStep
        label={t('next.label')}
        testId={testId}
        facts={[
          { term: t('next.who'), value: t('who.you') },
          { term: t('next.what'), value: <RequestedDocument request={request} /> },
          { term: t('next.until'), value: <OfficeDeadline dueAt={request.dueAt} /> },
        ]}
      />
      <MemberUploadLink
        claimId={claimId}
        requestId={request.requestId}
        nextStepLocale={locale}
        className="h-auto min-h-11 max-w-full gap-2 whitespace-normal px-4 py-2 text-center"
        size="xl"
        testId={`${testId}-upload`}
      >
        {t('case.addDocument')}
        <Upload aria-hidden="true" className="shrink-0" />
      </MemberUploadLink>
    </div>
  );
}

export function MemberPendingDocumentRow({
  claimId,
  request,
  testId = 'member-cases-next-request',
  nextStep,
}: Readonly<{
  claimId: string;
  request: Omit<PendingRequest, 'explanationForMember'>;
  testId?: string;
  nextStep?: boolean;
}>) {
  const t = useTranslations('claims.memberCase');
  const locale = useLocale();
  return (
    <div className="@container min-w-0" data-testid={testId}>
      <MemberUploadLink
        claimId={claimId}
        requestId={request.requestId}
        nextStepLocale={nextStep ? locale : undefined}
        testId={`${testId}-upload`}
        variant="outline"
        className="h-auto min-h-11 w-full justify-between whitespace-normal rounded-xl bg-card px-4 py-2 text-start"
      >
        <span className="min-w-0 text-left [overflow-wrap:anywhere]">
          <span className="type-label block text-muted-foreground">{t('next.label')}</span>
          <span className="flex items-baseline gap-1 text-sm">
            <span className="truncate">{request.requestedInformation}</span>
            <span aria-hidden="true">·</span>
            <time className="shrink-0 whitespace-nowrap" dateTime={request.dueAt}>
              {formatPilotDate(request.dueAt, locale, '')}
              <span className="hidden @min-[28rem]:inline">
                {' '}
                {formatPilotTime(request.dueAt, '')}
              </span>
            </time>
          </span>
          {hasOfficeDeadlinePassed(request.dueAt) && (
            <span className="block text-sm">{t('case.deadlinePassed')}</span>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
      </MemberUploadLink>
    </div>
  );
}
