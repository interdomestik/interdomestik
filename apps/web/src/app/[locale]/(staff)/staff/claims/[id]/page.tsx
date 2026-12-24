import { OfficeMemberHistory } from '@/components/crm/office-member-history';
import { deniesClaimMessageContent } from '@/lib/branch-manager-message-boundary';
import { OfficeContactPanel } from '@/features/office-agent-contact/office-contact-panel';
import { readOfficeContactPage } from '@/features/office-agent-contact/read.server';
import { ClaimMessageSummary } from '@/features/claims/communication/claim-message-summary';
import { BranchManagerStatusHistory } from '@/features/claims/communication/branch-manager-status-history';
import {
  getInformationRequests,
  readNoFeeEvidenceForAssignedStaff,
} from '@interdomestik/domain-claims';
import { ClaimInformationRequestForm } from '@/features/staff/claims/components/ClaimInformationRequestForm';
import { ClaimInformationRequests } from '@/features/member/claims/components/ClaimInformationRequests';
import { StaffClaimContext } from '@/features/staff/claims/components/StaffClaimContext';
import { StaffClaimWorkspaceHeader } from '@/features/staff/claims/components/StaffClaimWorkspaceHeader';
import {
  SECTION_CONTEXT,
  SECTION_HEADING,
  SECTION_REQUESTS,
  buildDossier,
  buildStaffClaimContextGroups,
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
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { StaffCaseHandling } from './staff-case-handling';
import { StaffCaseMessages } from './staff-case-messages';
import { loadStaffClaimReads } from './staff-claim-load-reads';
import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { openStaffCase, refuseStaffCase } from '@/features/staff/claims/server/open-staff-case';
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
  authority: TenantAuthority,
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
  const { readRegister, renderEvidence } = await prepareStaffClaimRegister({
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

  const contextGroups = buildStaffClaimContextGroups({
    agent: detail.agent,
    labels: {
      agentTitle: tClaims('details.staff_agent.section_title'),
      agentUnassigned: tClaims('staff_queue.assignment_state.unassigned'),
      allowanceRemaining: tClaims('details.staff_matter_allowance.remaining_this_year'),
      allowanceTitle: tClaims('details.staff_matter_allowance.section_title'),
      allowanceTotal: tClaims('details.staff_matter_allowance.plan_allowance'),
      allowanceUsed: tClaims('details.staff_matter_allowance.used_this_year'),
      claimTitle: tClaims('details.staff_claim.section_title'),
      memberTitle: tClaims('details.staff_member.section_title'),
      membershipField: tClaims('details.staff_member.membership_number'),
      nameField: tClaims('details.name'),
      slaTitle: tClaims('details.sla_status_label'),
      statusField: tClaims('details.staff_claim.status'),
      submittedField: tClaims('details.staff_claim.submitted'),
      updatedField: tClaims('details.staff_claim.updated'),
    },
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
    <div
      className={`${styles.workspace} min-w-0 space-y-6 [&_section]:scroll-mt-80 md:[&_section]:scroll-mt-20`}
      data-testid="staff-claim-detail-ready"
    >
      <StaffClaimWorkspaceHeader
        back={{ locale, claimId: id, role: session.user.role }}
        backLabel={tClaims('details.workspace.back')}
        dossier={buildDossier(detail.claim, locale, isStaff, currentAssigneeLabel, tClaims)}
        navLabel={tClaims('details.workspace.nav_label')}
        referenceLabel={tClaims('details.workspace.reference_label')}
        sections={sections}
        statusLabel={statusLabel}
      />
      {session.user.role === 'branch_manager' ? (
        <section
          className="rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-950"
          data-testid="staff-claim-readonly-notice"
        >
          {tClaims('details.branch_manager_readonly_notice')}
        </section>
      ) : null}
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

          <section
            aria-labelledby={`${SECTION_REQUESTS}-title`}
            className="space-y-4"
            data-testid="staff-claim-requests"
            id={SECTION_REQUESTS}
          >
            <h2 className={SECTION_HEADING} id={`${SECTION_REQUESTS}-title`}>
              {tClaims('details.workspace.requests')}
            </h2>
            {canRequestInformation(isAssignedStaff, claimStatus) && (
              <ClaimInformationRequestForm claimId={id} />
            )}
            <ClaimInformationRequests
              audience="staff"
              canAcknowledge={isAssignedStaff}
              claimId={id}
              requests={informationRequests}
            />
            {contactRequests !== undefined ? (
              <OfficeContactPanel key={id} caseId={id} initial={{ page: contactRequests }} />
            ) : null}
            {renderEvidence(tEvidence, tCommon)}
          </section>
          {isStaff ? (
            <StaffCaseMessages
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
          {isStaff ? <OfficeMemberHistory member={detail.member} /> : null}
          {register}
        </div>
        <div className={styles.context}>
          <StaffClaimContext
            groups={contextGroups}
            sectionId={SECTION_CONTEXT}
            title={tClaims('details.workspace.context')}
          />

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
        </div>
      </div>
    </div>
  );
}
