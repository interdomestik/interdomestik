import { FileText, Inbox, Phone } from 'lucide-react';
import type { ReactNode } from 'react';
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
import type { StaffCaseTranslations } from './staff-case-summary';

export function staffCaseRequestRows({
  claimId,
  canRequest,
  isAssignedStaff,
  requests,
  evidence,
  contact,
  tClaims,
  errorLabel,
}: Readonly<{
  claimId: string;
  canRequest: boolean;
  isAssignedStaff: boolean;
  requests: PublicInformationRequest[] | null;
  evidence: ReactNode;
  contact: Awaited<ReturnType<typeof readOfficeContactPage>> | undefined;
  tClaims: StaffCaseTranslations;
  errorLabel: string;
}>) {
  return {
    requestRow: (
      <section
        aria-labelledby={`${SECTION_REQUESTS}-title`}
        className="min-w-0"
        data-testid="staff-claim-requests"
      >
        <StaffClaimSection
          icon={Inbox}
          label={tClaims('details.picture.request')}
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
      </section>
    ),
    documentsRow: isAssignedStaff ? (
      <StaffClaimSection
        icon={FileText}
        label={tClaims('details.picture.documents')}
        childErrorLabel={errorLabel}
      >
        {evidence}
        {requests?.length ? (
          <a
            className="inline-flex min-h-11 items-center underline"
            href={`#${SECTION_REQUESTS}`}
            data-claim-row-jump
          >
            {tClaims('details.picture.request')}
          </a>
        ) : null}
      </StaffClaimSection>
    ) : null,
    contactRow:
      contact !== undefined ? (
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
      ) : null,
  };
}
