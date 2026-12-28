'use client';

import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { OfficeDeadline, RequestedDocument } from './member-case-turn-box';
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
