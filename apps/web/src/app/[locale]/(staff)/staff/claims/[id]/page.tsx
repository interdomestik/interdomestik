import { StaffClaimSectionScope } from '@/features/staff/claims/components/staff-claim-section-scope';
import { staffCaseBranchHome, staffCaseContext, staffCaseLinks } from './staff-case-context';
import { staffCaseRequestRows } from './staff-case-requests';
import { StaffCaseOverview } from './staff-case-overview';
import { deniesClaimMessageContent } from '@/lib/branch-manager-message-boundary';
import { getInformationRequests, readStaffCaseQueueAttention } from '@interdomestik/domain-claims';
import { StaffClaimContext } from '@/features/staff/claims/components/StaffClaimContext';
import { StaffClaimWorkspaceHeader } from '@/features/staff/claims/components/StaffClaimWorkspaceHeader';
import {
  SECTION_CONTEXT,
  STAFF_CLAIM_QUEUE_DESTINATIONS,
  buildDossier,
  canRequestInformation,
  findAssigneeLabel,
  hasSuccessfulMessageRead,
  isVerificationGuidancePhase,
  readInitialMessages,
  toClaimStatus,
} from '@/features/staff/claims/components/staff-claim-workspace-view';
import { StaffCaseHistory } from './staff-case-history';
import { deriveClaimSlaPhase } from '@/features/claims/policy';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { StaffCaseHandling } from './staff-case-handling';
import { StaffCaseMessages } from './staff-case-messages';
import { loadRoleScopedReads, loadStaffClaimReads } from './staff-claim-load-reads';
import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { openStaffCase, refuseStaffCase } from '@/lib/open-staff-case';
import styles from './staff-case-workspace.module.css';
import { StaffCaseDocuments, StaffCaseNote } from './staff-case-summary';
import { parameterFreeFailure } from '@/actions/staff-claims/register-failure';
import * as Sentry from '@sentry/nextjs';
import {
  prepareStaffClaimRegister,
  readStaffClaimRegisterPages,
  type StaffClaimRegisterSearchParams,
} from './staff-claim-register';
interface PageProps {
  params: Promise<{ locale: string; id: string }>;
  searchParams?: Promise<StaffClaimRegisterSearchParams>;
}
export default async function StaffClaimDetailsPage({
  params,
  searchParams,
}: Readonly<PageProps>): Promise<React.JSX.Element> {
  const { id, locale } = await params;
  const pages = readStaffClaimRegisterPages(await searchParams);
  setRequestLocale(locale);
  const [tClaims, tStatus, tEvidence, tCommon, tCorrespondence, tHandoffs] = await Promise.all([
    getTranslations({ locale, namespace: 'agent-claims.claims' }),
    getTranslations({ locale, namespace: 'claims-tracking.status' }),
    getTranslations({ locale, namespace: 'claims' }),
    getTranslations({ locale, namespace: 'common' }),
    getTranslations({ locale, namespace: 'staff-correspondence.list' }),
    getTranslations({ locale, namespace: 'agent-claims.claims.support_handoffs' }),
  ]);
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
  const canRequest = canRequestInformation(isAssignedStaff, claimStatus);
  const attention = canRequest
    ? await readStaffCaseQueueAttention(session, authority, id).catch(error => {
        Sentry.captureException(parameterFreeFailure(error, 'assigned case attention read'));
        return null;
      })
    : undefined;
  const { readRegister, renderEvidence, documents } = await prepareStaffClaimRegister({
    session,
    authority,
    claim: detail.claim,
    claimId: id,
    locale,
    isAssignedStaff,
    pages,
  });
  const slaPhaseLabel = isVerificationGuidancePhase(claimStatus, slaPhase)
    ? tClaims('details.verification_guidance')
    : tClaims(`details.sla_phase.${slaPhase}`);
  const statusLabel = tStatus(claimStatus);
  const { sections, lateLabel } = staffCaseLinks({
    status: claimStatus,
    isStaff,
    isAssignedStaff,
    tClaims,
    tEvidence,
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
  const { requestRow, documentsRow, contactRow } = staffCaseRequestRows({
    claimId: id,
    canRequest,
    isAssignedStaff,
    requests: informationRequests,
    evidence: renderEvidence(tEvidence, tCommon),
    contact: contactRequests,
    tClaims,
    errorLabel: tCommon('errors.generic'),
  });
  const dossier = buildDossier(detail.claim, locale, isStaff, null, tClaims);
  const register = await readRegister(tClaims, sections, statusLabel, dossier.reference);
  const messages = isStaff ? (
    <StaffCaseMessages
      publicLabel={tClaims('details.picture.message')}
      title={tClaims('details.messages')}
      replyGuidance={tClaims('details.workspace.reply_guidance')}
      panel={{
        audienceGuidance: {
          public: tClaims('staff_actions.status_update.visible_to_member'),
          internal: tClaims('details.workspace.internal_note_guidance'),
        },
        internalLabel: tClaims('details.picture.internal_note'),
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
  ) : null;
  function caseNote() {
    const latest = statusHistory[0];
    const status = latest?.toStatus ? toClaimStatus(latest.toStatus) : claimStatus;
    if (latest?.note) return latest.note;
    return status === 'resolved' ? tEvidence('memberCase.phase.resolved') : tStatus(status);
  }
  return (
    <StaffClaimSectionScope
      key={id}
      queueDestinations={STAFF_CLAIM_QUEUE_DESTINATIONS}
      className={`${styles.workspace} min-w-0 space-y-3 [&_section]:scroll-mt-4 md:[&_section]:scroll-mt-20`}
      data-wp18-theme="staff"
      data-testid="staff-claim-detail-ready"
    >
      <StaffClaimWorkspaceHeader
        back={{ locale, claimId: id, role: session.user.role }}
        branchHome={await staffCaseBranchHome(locale, session.user)}
        backLabel={tClaims('details.workspace.back')}
        dossier={dossier}
        caseTitle={detail.claim.title?.trim()}
        collapseIndex
        navLabel={tClaims('details.workspace.nav_label')}
        handoffsLabel={tHandoffs('title')}
        lateLabel={lateLabel}
        referenceLabel={tClaims('details.workspace.reference_label')}
        sections={sections}
        statusLabel={statusLabel}
      />
      <div className={styles.columns}>
        <div className={styles.overview}>
          <StaffCaseOverview
            staff={isStaff}
            isAssignedStaff={isAssignedStaff}
            unassigned={!detail.claim.staffId}
            readOnlyLabel={isStaff ? undefined : tClaims('details.branch_manager_readonly_notice')}
            status={claimStatus}
            statusLabel={statusLabel}
            memberName={detail.member.fullName}
            correspondenceLabel={tCorrespondence('title')}
            correspondenceOverdueLabel={tCorrespondence('overdue')}
            assignee={isStaff ? currentAssigneeLabel : undefined}
            attention={attention}
            requests={informationRequests}
            locale={locale}
            tClaims={tClaims}
            tEvidence={tEvidence}
          />
          {isAssignedStaff && (
            <StaffCaseDocuments requests={informationRequests} documents={documents} t={tClaims} />
          )}
          <StaffCaseNote note={caseNote()} t={tClaims} />
        </div>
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
                workspace: {
                  assignmentLabel: tClaims('details.picture.assign'),
                  statusLabel: tClaims('details.picture.status'),
                  agreementLabel: tClaims('details.picture.agreement'),
                  afterStatus: (
                    <>
                      {messages}
                      {documentsRow}
                    </>
                  ),
                  afterAgreement: (
                    <>
                      {register}
                      {requestRow}
                    </>
                  ),
                },
                density: 'compact',
              }}
            />
          ) : (
            <>
              {requestRow}
              {register}
            </>
          )}
          {contactRow}

          <StaffClaimContext
            groups={contextGroups}
            sectionId={SECTION_CONTEXT}
            title={tClaims('details.workspace.context')}
            errorLabel={tCommon('errors.generic')}
          />
          <StaffCaseHistory
            claimId={id}
            authority={authority}
            restricted={restricted}
            staffMember={isStaff ? detail.member : null}
            statusHistory={statusHistory}
            statusLabel={status => tStatus(toClaimStatus(status))}
            errorLabel={tCommon('errors.generic')}
            locale={locale}
            t={tClaims}
          />
        </div>
      </div>
    </StaffClaimSectionScope>
  );
}
