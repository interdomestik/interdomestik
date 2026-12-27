import { FileText, Inbox, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
import type { getTranslations } from 'next-intl/server';
import { ClaimInformationRequestForm } from '@/features/staff/claims/components/ClaimInformationRequestForm';
import { ClaimInformationRequests } from '@/features/member/claims/components/ClaimInformationRequests';
import { OfficeContactPanel } from '@/features/office-agent-contact/office-contact-panel';
import type { readOfficeContactPage } from '@/features/office-agent-contact/read.server';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { StaffClaimSection } from '@/features/staff/claims/components/staff-claim-section';
import {
  SECTION_HEADING,
  SECTION_REQUESTS,
} from '@/features/staff/claims/components/staff-claim-workspace-view';

export function StaffCaseRequests({
  claimId,
  canRequest,
  isAssignedStaff,
  requests,
  documentsEmpty,
  evidence,
  contact,
  tClaims,
  tEvidence,
  errorLabel,
}: Readonly<{
  claimId: string;
  canRequest: boolean;
  isAssignedStaff: boolean;
  requests: PublicInformationRequest[] | null;
  documentsEmpty: boolean;
  evidence: ReactNode;
  contact: Awaited<ReturnType<typeof readOfficeContactPage>> | undefined;
  tClaims: Awaited<ReturnType<typeof getTranslations<'agent-claims.claims'>>>;
  tEvidence: Awaited<ReturnType<typeof getTranslations<'claims'>>>;
  errorLabel: string;
}>) {
  const open = requests?.find(request => request.status === 'open');
  return (
    <section
      aria-labelledby={`${SECTION_REQUESTS}-title`}
      className="space-y-4"
      data-testid="staff-claim-requests"
    >
      <StaffClaimSection
        icon={Inbox}
        label={tClaims('details.workspace.requests')}
        notice={open ? tEvidence(`informationRequests.progress.${open.progress}`) : undefined}
        childErrorLabel={errorLabel}
      >
        <div id={SECTION_REQUESTS} className="space-y-4 scroll-mt-4 md:scroll-mt-20">
          <h2 className={SECTION_HEADING} id={`${SECTION_REQUESTS}-title`}>
            {tClaims('details.workspace.requests')}
          </h2>
          {canRequest && <ClaimInformationRequestForm claimId={claimId} />}
          <ClaimInformationRequests
            audience="staff"
            canAcknowledge={isAssignedStaff}
            claimId={claimId}
            requests={requests}
          />
        </div>
      </StaffClaimSection>
      {isAssignedStaff && (
        <StaffClaimSection
          icon={FileText}
          label={tEvidence('detail.evidence')}
          notice={documentsEmpty ? tEvidence('detail.documentsEmpty') : undefined}
          childErrorLabel={errorLabel}
        >
          {evidence}
        </StaffClaimSection>
      )}
      {contact !== undefined ? (
        <StaffClaimSection
          icon={Phone}
          label={tClaims('officeContact.title')}
          notice={
            contact?.requests.some(item => item.status === 'open')
              ? tClaims('officeContact.status.open')
              : undefined
          }
          childErrorLabel={errorLabel}
        >
          <OfficeContactPanel key={claimId} caseId={claimId} initial={{ page: contact }} />
        </StaffClaimSection>
      ) : null}
    </section>
  );
}
