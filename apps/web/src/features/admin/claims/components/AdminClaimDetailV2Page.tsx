import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import { isInboundPilotCase } from '@interdomestik/domain-claims/claims/inbound-upload';
import { caseRegister } from '@/features/staff/claims/components/StaffClaimCaseRegister';
import { clampPage } from '@/lib/pagination';
import { deniesClaimMessageContent } from '@/lib/branch-manager-message-boundary';
import { ClaimMessageSummary } from '@/features/claims/communication/claim-message-summary';
import { MessagingPanel } from '@/components/messaging/messaging-panel';
import { ClaimOpsTimelineSection } from '@/features/admin/claims/components/detail/ClaimOpsTimelineSection';
import { getNextActions } from '@/features/admin/claims/components/detail/getNextActions';
import { ClaimDescriptionCard } from '@/features/admin/claims/components/ops/ClaimDescriptionCard';
import { ClaimHeader } from '@/features/admin/claims/components/ops/ClaimHeader';
import { ClaimantInfoCard } from '@/features/admin/claims/components/ops/ClaimantInfoCard';
import { EvidencePanel } from '@/features/admin/claims/components/ops/EvidencePanel';
import { NextActionsCard } from '@/features/admin/claims/components/ops/NextActionsCard';
import {
  getOpsClaimDetail,
  type OpsClaimDetailSearch,
} from '@/features/admin/claims/server/getOpsClaimDetail';
import { ClaimDetailPageLinks, ClaimStaffSearch } from './detail/ClaimDetailReadControls';
import { ROLES } from '@interdomestik/shared-auth';
import registerStyles from './admin-office-register.module.css';
import { Card, CardContent } from '@interdomestik/ui/components/card';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import styles from './admin-claims-workspace.module.css';

export async function AdminClaimDetailV2Page({
  id,
  locale,
  search = {},
}: {
  id: string;
  locale: string;
  search?: OpsClaimDetailSearch;
}): Promise<React.JSX.Element> {
  setRequestLocale(locale);

  const result = await getOpsClaimDetail(id, search);
  if (result.kind === 'not_found') return notFound();

  const {
    data,
    staffPage,
    documentsNextCursor,
    authorized: { session, authority },
  } = result;
  const canAssign = staffPage !== null;
  const branchManager = session.user.role === 'branch_manager';
  const inboundPilot = !branchManager && (await isInboundPilotCase(authority, id));
  const nextActions = getNextActions(data, session.user.id);
  const { correspondencePage, ...adminQuery } = search;
  const officeRegister =
    session.user.role === ROLES.admin || session.user.role === ROLES.tenant_admin
      ? await caseRegister(session, authority, { id: data.id, staffId: null }, null, locale, {
          correspondencePage: clampPage(Number(correspondencePage)),
          adminQuery,
        })
      : null;
  const showStaffSearch =
    staffPage &&
    [nextActions.primary, ...nextActions.secondary].some(
      action => action?.type === 'assign' || action?.type === 'reassign'
    );

  const summaryFirst = canAssign && data.isUnassigned;
  const handling = (
    <div data-admin-claim-handling="" data-workspace-controls="">
      {showStaffSearch && (
        <ClaimStaffSearch claimId={data.id} search={search} nextCursor={staffPage.nextCursor} />
      )}
      <NextActionsCard
        claim={data}
        nextActions={nextActions}
        locale={locale}
        currentUserId={session.user.id}
        allStaff={staffPage?.items ?? []}
        canAssign={canAssign}
        readOnly={!canAssign}
      />
    </div>
  );

  return (
    <div
      data-admin-claim-detail=""
      className={`flex min-w-0 flex-col gap-6 animate-in fade-in duration-500 ${styles.detail}`}
    >
      <div className={styles.header}>
        <ClaimHeader claim={data} showAssignee={canAssign} locale={locale} />
      </div>

      {summaryFirst && (
        <>
          <div data-testid="admin-unassigned-summary">
            <CasePhase phase={casePhaseFromStatus(data.status)} turn={null} size="officeList" />
          </div>
          {handling}
        </>
      )}

      {/* 3-Pane Cockpit Layout: 3 | 6 | 3 */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
        {/* LEFT PANE: Context (Claimant, Description, Branch) */}
        <div className="col-span-1 md:col-span-12 lg:col-span-3 flex flex-col gap-6 lg:sticky lg:top-24">
          <ClaimantInfoCard
            memberName={data.memberName}
            memberEmail={data.memberEmail}
            memberNumber={data.memberNumber}
            branchCode={data.branchCode}
            claimAmount={data.claimAmount}
          />

          <ClaimDescriptionCard description={data.description} />
        </div>

        {/* CENTER PANE: Action Workflow */}
        <div className="col-span-1 md:col-span-12 lg:col-span-6 flex min-w-0 flex-col gap-6">
          {!summaryFirst && handling}

          {/* 2. Messaging (Communication) */}
          {deniesClaimMessageContent(session.user.role) ? (
            <ClaimMessageSummary claimId={data.id} authority={authority} />
          ) : (
            <MessagingPanel
              claimId={data.id}
              currentUser={{
                id: session.user.id,
                name: session.user.name,
                image: session.user.image ?? null,
                role: session.user.role || 'admin',
              }}
              isAgent={true}
              allowInternal={canAssign}
            />
          )}

          {officeRegister && <div className={registerStyles.register}>{officeRegister}</div>}

          {/* 3. Timeline (Audit Trail) */}
          {/* Programmatic focus target for the "Review blockers" next action (keyboard/AT). */}
          <div id="timeline-section" tabIndex={-1}>
            <Card>
              <CardContent className="pt-6">
                <Suspense fallback={<div className="h-20 animate-pulse bg-muted/50 rounded" />}>
                  <ClaimOpsTimelineSection
                    locale={locale}
                    claimId={data.id}
                    authority={authority}
                    viewerRole="admin"
                    showNotes={true}
                  />
                </Suspense>
              </CardContent>
            </Card>
          </div>
        </div>

        {/* RIGHT PANE: Evidence & Docs */}
        <div
          className="col-span-1 md:col-span-12 lg:col-span-3 flex min-w-0 flex-col gap-6 lg:sticky lg:top-24"
          data-admin-claim-evidence=""
          data-workspace-controls=""
        >
          {/* Use the new pure EvidencePanel with explicit mapping */}
          <EvidencePanel
            claimId={data.id}
            viewerRole={session.user.role}
            documentSummary={data.documentSummary}
            readOnly={branchManager}
            inboundPilot={inboundPilot}
            docs={data.docs.map(d => ({
              id: d.id,
              url: d.url,
              name: d.name,
            }))}
          />
          {!branchManager && (
            <ClaimDetailPageLinks
              claimId={data.id}
              search={search}
              nextCursor={documentsNextCursor}
              cursorKey="documentsAfter"
            />
          )}
        </div>
      </div>
    </div>
  );
}
