'use client';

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
  return (
    <ClaimInformationRequests
      audience={audience}
      claimId={claimId}
      requests={requests}
      confirmationLabel={confirmationLabel}
      renderMemberRequest={request => (
        <MemberInformationRequestCard key={request.requestId} claimId={claimId} request={request} />
      )}
    />
  );
}
