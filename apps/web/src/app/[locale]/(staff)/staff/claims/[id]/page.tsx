import { History } from 'lucide-react';
import { ClaimSectionScope } from '@/features/member/claims/components/member-claim-section';
import { StaffClaimSection } from '@/features/staff/claims/components/staff-claim-section';
import { staffCaseContext } from './staff-case-context';
import { StaffCaseRequests } from './staff-case-requests';
import { StaffCaseOverview } from './staff-case-overview';
import { OfficeMemberHistory } from '@/components/crm/office-member-history';
import { deniesClaimMessageContent } from '@/lib/branch-manager-message-boundary';
import { readOfficeContactPage } from '@/features/office-agent-contact/read.server';
import { ClaimMessageSummary } from '@/features/claims/communication/claim-message-summary';
import { BranchManagerStatusHistory } from '@/features/claims/communication/branch-manager-status-history';
import {
  getInformationRequests,
  readNoFeeEvidenceForAssignedStaff,
} from '@interdomestik/domain-claims';
import { StaffClaimContext } from '@/features/staff/claims/components/StaffClaimContext';
import { StaffClaimWorkspaceHeader } from '@/features/staff/claims/components/StaffClaimWorkspaceHeader';
import {
  SECTION_CONTEXT,
  buildDossier,
  buildStaffClaimSections,
  canRequestInformation,
  findAssigneeLabel,
  hasSuccessfulMessageRead,
  isVerificationGuidancePhase,
  readInitialMessages,
  toClaimStatus,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import { StaffStatusHistory } from '@/features/staff/claims/components/StaffStatusHistory';
import { deriveClaimSlaPhase } from '@/features/claims/policy';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { StaffCaseHandling } from './staff-case-handling';
import { StaffCaseMessages } from './staff-case-messages';
import { loadStaffClaimReads } from './staff-claim-load-reads';
import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { openStaffCase, refuseStaffCase } from '@/lib/open-staff-case';
import styles from './staff-case-workspace.module.css';
import {
  prepareStaffClaimRegister,
  readStaffClaimRegisterPages,
  type StaffClaimRegisterSearchParams,
} from './staff-claim-register';

interface PageProps {
  params: Promise<{ locale: string; id: string }>;
  searchParams?: Promise<StaffClaimRegisterSearchParams>;
}

/** Reads that depend on the viewer's role and assignment, kept out of the page's main flow. */
async function loadRoleScopedReads(
  user: { id: string; role?: string | null },
  authority: Parameters<typeof openStaffCase>[0],
  claimId: string,
  claimStaffId: string | null | undefined
) {
  const isStaff = user.role === 'staff';
  const isAssignedStaff = isStaff && claimStaffId === user.id;
  const contactRequests =
    isAssignedStaff || user.role === 'branch_manager'
      ? await readOfficeContactPage(authority, claimId)
      : undefined;
  // Reason code and date only, for the assigned staff member; nobody else gets a no-fee read.
  const noFeeEvidence = isAssignedStaff
    ? await readNoFeeEvidenceForAssignedStaff(authority, claimId)
    : null;
  return { isStaff, isAssignedStaff, contactRequests, noFeeEvidence };
}

export default async function StaffClaimDetailsPage({
  params,
  searchParams,
}: Readonly<PageProps>): Promise<React.JSX.Element> {
  const { id, locale } = await params;
  const pages = readStaffClaimRegisterPages(await searchParams);
  setRequestLocale(locale);
  const tClaims = await getTranslations({ locale, namespace: 'agent-claims.claims' });
  const tStatus = await getTranslations({ locale, namespace: 'claims-tracking.status' });
  const tEvidence = await getTranslations({ locale, namespace: 'claims' });
  const tCommon = await getTranslations({ locale, namespace: 'common' });
  const tCorrespondence = await getTranslations({ locale, namespace: 'staff-correspondence.list' });

  const session = requireSessionOrRedirect(await getSessionSafe('StaffClaimDetailsPage'), locale);
  if (session.user.role !== 'staff' && session.user.role !== 'branch_manager') {
    return refuseStaffCase(session.user.id, id);
  }

  // Bind these readers to the authenticated user's authority, including their exact role/branch.
  const authority = await authorizeStaffClaimPage(session.user);
  if (!authority) return refuseStaffCase(session.user.id, id);

  const detail = await openStaffCase(authority, id);
  if (!detail) return notFound();
  const restricted = deniesClaimMessageContent(session.user.role);
  const [statusHistory, assignmentOptions, initialMessagesResult] = await loadStaffClaimReads(
    session,
    authority,
    id,
    restricted
  );

  const currentAssigneeLabel = findAssigneeLabel(assignmentOptions, detail.claim.staffId);
  const initialMessages = readInitialMessages(initialMessagesResult);
  const claimStatus = toClaimStatus(detail.claim.status);
  const slaPhase = deriveClaimSlaPhase(claimStatus);
  const informationRequests = await getInformationRequests(session, authority, id).catch(
    () => null
  );

  const { isStaff, isAssignedStaff, contactRequests, noFeeEvidence } = await loadRoleScopedReads(
    session.user,
    authority,
    id,
    detail.claim.staffId
  );
  // Failed staff reads remain recoverable failures; do not flatten them into empty conversations.
  const serverReadSucceeded = hasSuccessfulMessageRead(initialMessagesResult);
  const initialReadFailed = isStaff && !serverReadSucceeded;
  const { readRegister, renderEvidence, documentsEmpty } = await prepareStaffClaimRegister({
    session,
    authority,
    claim: detail.claim,
    claimId: id,
    locale,
    isAssignedStaff,
    pages,
  });
  // The information-request card owns real member duties; generic phase copy stays neutral.
  const slaPhaseLabel = isVerificationGuidancePhase(claimStatus, slaPhase)
    ? tClaims('details.verification_guidance')
    : tClaims(`details.sla_phase.${slaPhase}`);

  const statusLabel = tStatus(claimStatus);
  const sections = buildStaffClaimSections(isStaff, {
    context: tClaims('details.workspace.context'),
    handling: tClaims('details.workspace.handling'),
    history: tClaims('details.workspace.history'),
    messages: tClaims('details.messages'),
    basis: tClaims('details.workspace.basis'),
    procedure: tClaims('details.workspace.procedure'),
    requests: tClaims('details.workspace.requests'),
    documents: isAssignedStaff ? tEvidence('detail.evidence') : undefined,
  });

  const contextGroups = staffCaseContext({
    agent: detail.agent,
    tClaims,
    locale,
    matterAllowance: detail.matterAllowance,
    memberFullName: detail.member.fullName,
    membershipNumber: detail.member.membershipNumber,
    slaPhase,
    slaPhaseLabel,
    statusValue: statusLabel,
    submittedAt: detail.claim.submittedAt,
    updatedAt: detail.claim.updatedAt,
  });
  const register = await readRegister(tClaims, sections, statusLabel);
  return (
    <ClaimSectionScope
      className={`${styles.workspace} min-w-0 space-y-3 [&_section]:scroll-mt-4 md:[&_section]:scroll-mt-20`}
      data-wp18-theme="staff"
      data-testid="staff-claim-detail-ready"
    >
      <StaffClaimWorkspaceHeader
        back={{ locale, claimId: id, role: session.user.role }}
        backLabel={tClaims('details.workspace.back')}
        dossier={buildDossier(detail.claim, locale, isStaff, currentAssigneeLabel, tClaims)}
        overview={
          <StaffCaseOverview
            staff={isStaff}
            isAssignedStaff={isAssignedStaff}
            unassigned={!detail.claim.staffId}
            readOnlyLabel={isStaff ? undefined : tClaims('details.branch_manager_readonly_notice')}
            status={claimStatus}
            statusLabel={statusLabel}
            memberName={detail.member.fullName}
            assignee={currentAssigneeLabel}
            correspondenceLabel={tCorrespondence('title')}
            requests={informationRequests}
            locale={locale}
            tClaims={tClaims}
            tEvidence={tEvidence}
          />
        }
        navLabel={tClaims('details.workspace.nav_label')}
        referenceLabel={tClaims('details.workspace.reference_label')}
        sections={sections}
        statusLabel={statusLabel}
      />
      <div className={styles.columns}>
        <div className={styles.record}>
          {isStaff ? (
            <StaffCaseHandling
              title={tClaims('details.workspace.handling')}
              reassignmentGuidance={tClaims('details.workspace.reassignment_guidance')}
              panel={{
                acceptedRecoveryPrerequisites: detail.acceptedRecoveryPrerequisites,
                claimId: detail.claim.id,
                recoveryDecision: detail.recoveryDecision,
                commercialAgreement: detail.commercialAgreement,
                successFeeCollection: detail.successFeeCollection,
                noFeeEvidence,
                currentStatus: claimStatus,
                staffId: session.user.id,
                assigneeId: detail.claim.staffId,
                assignmentOptions,
                currentAssigneeLabel,
                assignmentExitHref:
                  session.user.branchId == null ? `/${locale}/staff/claims` : undefined,
                density: 'compact',
              }}
            />
          ) : null}
          {isStaff ? (
            <StaffCaseMessages
              publicLabel={tClaims('staff_actions.status_update.visible_to_member')}
              title={tClaims('details.messages')}
              replyGuidance={tClaims('details.workspace.reply_guidance')}
              panel={{
                audienceGuidance: {
                  public: tClaims('staff_actions.status_update.visible_to_member'),
                  internal: tClaims('details.workspace.internal_note_guidance'),
                },
                claimId: detail.claim.id,
                currentUser: {
                  id: session.user.id,
                  name: session.user.name ?? 'Staff',
                  image: session.user.image ?? null,
                  role: session.user.role || 'staff',
                },
                allowInternal: true,
                initialMessages,
                initialCanAcknowledge: initialMessagesResult.canAcknowledge === true,
                initialReadFailed,
                fetchOnMount: false,
              }}
            />
          ) : null}
          <StaffCaseRequests
            claimId={id}
            canRequest={canRequestInformation(isAssignedStaff, claimStatus)}
            isAssignedStaff={isAssignedStaff}
            requests={informationRequests}
            documentsEmpty={documentsEmpty}
            evidence={renderEvidence(tEvidence, tCommon)}
            contact={contactRequests}
            tClaims={tClaims}
            tEvidence={tEvidence}
            errorLabel={tCommon('errors.generic')}
          />
          {register}
        </div>
        <div className={styles.context}>
          <StaffClaimContext
            groups={contextGroups}
            sectionId={SECTION_CONTEXT}
            title={tClaims('details.workspace.context')}
            errorLabel={tCommon('errors.generic')}
          />
          <StaffClaimSection
            icon={History}
            label={tClaims('details.workspace.history')}
            childErrorLabel={tCommon('errors.generic')}
          >
            {restricted ? (
              <>
                <ClaimMessageSummary claimId={id} authority={authority} />
                <BranchManagerStatusHistory claimId={id} authority={authority} />
              </>
            ) : (
              <StaffStatusHistory
                statusHistory={statusHistory}
                locale={locale}
                latestTitle={tClaims('details.staff_note.section_title')}
                emptyLabel={tClaims('details.staff_note.empty')}
                historyTitle={tClaims('details.staff_note.history_title')}
                statusLabel={status => tStatus(toClaimStatus(status))}
              />
            )}
            {isStaff ? <OfficeMemberHistory member={detail.member} /> : null}
          </StaffClaimSection>
        </div>
      </div>
    </ClaimSectionScope>
  );
}
