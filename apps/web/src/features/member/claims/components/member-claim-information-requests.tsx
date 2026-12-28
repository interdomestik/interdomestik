'use client';

import { useTranslations } from 'next-intl';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { ClaimInformationRequests } from './ClaimInformationRequests';
import { MemberInformationRequestCard } from './member-information-request-card';

export function MemberClaimInformationRequests({
  audience,
  claimId,
  requests,
  confirmationLabel,
}: Readonly<{
  audience: 'member';
  claimId: string;
  requests: PublicInformationRequest[] | null;
  confirmationLabel?: string;
}>) {
  const t = useTranslations('claims.memberCase.request');
  const acknowledged = requests?.some(request =>
    request.evidence.some(evidence => Boolean(evidence.acknowledgedAt))
  );
  return (
    <ClaimInformationRequests
      audience={audience}
      claimId={claimId}
      requests={requests}
      confirmationLabel={confirmationLabel}
      confirmationSummary={acknowledged ? t('seen') : undefined}
      renderMemberRequest={request => (
        <MemberInformationRequestCard key={request.requestId} claimId={claimId} request={request} />
      )}
    />
  );
}
