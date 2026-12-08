'use client';

import { AcceptedRecoveryPrerequisitesSection } from './accepted-recovery-prerequisites-section';
import { AssignmentSection } from './assignment-section';
import { ClaimActionPanelProvider } from './context';
import { CommercialScopeRestrictionSection } from './commercial-scope-restriction-section';
import { EscalationAgreementSection } from './escalation-agreement-section';
import { NoFeeEvidenceSection } from './no-fee-evidence-section';
import { RecoveryDecisionSection } from './recovery-decision-section';
import { StatusUpdateSection } from './status-update-section';
import { SuccessFeeCollectionSection } from './success-fee-collection-section';
import { useClaimActionPanelModel } from './use-claim-action-panel-model';
import type { ClaimActionPanelProps } from './types';

// Opt-in presentation density for narrow viewports with enlarged text. Pure CSS: it only lets the
// existing controls shrink and wrap instead of holding their min-content width, and never clips,
// hides, truncates, or scales down any content.
const COMPACT_PANEL_CLASSNAME = [
  'p-3 sm:p-4 md:p-6',
  '[&_*]:min-w-0',
  '[&_label]:[overflow-wrap:anywhere]',
  '[&_span]:[overflow-wrap:anywhere]',
  '[&_p]:[overflow-wrap:anywhere]',
  '[&_h3]:[overflow-wrap:anywhere]',
  '[&_h4]:[overflow-wrap:anywhere]',
  '[&_button]:h-auto [&_button]:min-h-[2.5rem] [&_button]:whitespace-normal',
  '[&_input]:max-w-full [&_select]:max-w-full [&_textarea]:max-w-full',
].join(' ');

// A native disabled fieldset disables every nested control; it adds no visual chrome.
const FIELDSET_CLASSNAME = 'm-0 min-w-0 space-y-6 border-0 p-0';

export function ClaimActionPanel(props: ClaimActionPanelProps) {
  const model = useClaimActionPanelModel(props);
  const densityClassName = props.density === 'compact' ? COMPACT_PANEL_CLASSNAME : 'p-6';
  // The server enforces the same rule: only the assignee changes the case; a status change may
  // also take over an unassigned case. Summaries stay visible; only the controls are disabled.
  const isAssignee = props.assigneeId === props.staffId;
  const canChangeStatus = isAssignee || props.assigneeId === null;
  // Same rule for the assignment: a colleague's assigned case is reassigned only by the office lead.
  const canChangeAssignment = canChangeStatus;

  return (
    <ClaimActionPanelProvider value={model.contextValue}>
      <div
        className={`bg-white rounded-lg border shadow-sm space-y-6 ${densityClassName}`}
        data-testid="staff-claim-action-panel"
      >
        <h3 className="font-semibold text-lg">{model.contextValue.t('staff_actions.title')}</h3>

        <CommercialScopeRestrictionSection commercialScope={model.resolvedCommercialScope} />

        <AssignmentSection
          assignmentLabel={model.assignmentLabel}
          renderedAssignmentOptions={model.renderedAssignmentOptions}
          selectedAssigneeId={model.selectedAssigneeId}
          setSelectedAssigneeId={model.setSelectedAssigneeId}
          hasAssignmentChanged={model.hasAssignmentChanged}
          hasAssignableOptions={props.assignmentOptions.length > 0}
          canChangeAssignment={canChangeAssignment}
          onAssign={model.handleAssign}
        />

        {isAssignee ? null : (
          <p
            className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950"
            data-testid="staff-assignee-only-notice"
          >
            {model.contextValue.t('staff_actions.assignee_only')}
          </p>
        )}

        <fieldset
          className={FIELDSET_CLASSNAME}
          data-testid="staff-assignee-case-actions"
          disabled={!isAssignee}
        >
          <RecoveryDecisionSection
            declineReasonCode={model.declineReasonCode}
            decisionExplanation={model.decisionExplanation}
            locale={model.locale}
            recoveryDeclineReasonOptions={model.recoveryDeclineReasonOptions}
            resolvedRecoveryDecision={model.resolvedRecoveryDecision}
            onAcceptRecoveryDecision={model.handleAcceptRecoveryDecision}
            onDeclineRecoveryDecision={model.handleDeclineRecoveryDecision}
            setDeclineReasonCode={model.setDeclineReasonCode}
            setDecisionExplanation={model.setDecisionExplanation}
          />

          <AcceptedRecoveryPrerequisitesSection
            prerequisites={model.resolvedAcceptedRecoveryPrerequisites}
          />

          <EscalationAgreementSection
            canSaveAgreement={model.canSaveAgreement}
            decisionNextStatus={model.decisionNextStatus}
            decisionReason={model.decisionReason}
            escalationDecisionStatusOptions={model.escalationDecisionStatusOptions}
            feePercentage={model.feePercentage}
            legalActionCapPercentage={model.legalActionCapPercentage}
            minimumFee={model.minimumFee}
            paymentAuthorizationState={model.paymentAuthorizationState}
            resolvedAcceptedRecoveryPrerequisites={model.resolvedAcceptedRecoveryPrerequisites}
            resolvedAgreement={model.resolvedAgreement}
            termsVersion={model.termsVersion}
            onAgreementSave={model.handleAgreementSave}
            setDecisionNextStatus={model.setDecisionNextStatus}
            setDecisionReason={model.setDecisionReason}
            setFeePercentage={model.setFeePercentage}
            setLegalActionCapPercentage={model.setLegalActionCapPercentage}
            setMinimumFee={model.setMinimumFee}
            setPaymentAuthorizationState={model.setPaymentAuthorizationState}
            setTermsVersion={model.setTermsVersion}
          />

          <SuccessFeeCollectionSection
            canSaveSuccessFeeCollection={model.canSaveSuccessFeeCollection}
            deductionPath={model.deductionPath}
            hasCommercialAgreement={model.hasCommercialAgreement}
            recoveredAmount={model.recoveredAmount}
            resolvedAcceptedRecoveryPrerequisites={model.resolvedAcceptedRecoveryPrerequisites}
            resolvedSuccessFeeCollection={model.resolvedSuccessFeeCollection}
            onSuccessFeeCollectionSave={model.handleSuccessFeeCollectionSave}
            setDeductionPath={model.setDeductionPath}
            setRecoveredAmount={model.setRecoveredAmount}
          />
        </fieldset>

        <NoFeeEvidenceSection
          canRecord={props.assigneeId === props.staffId}
          recordedEvidence={props.noFeeEvidence ?? null}
        />

        <fieldset
          className={FIELDSET_CLASSNAME}
          data-testid="staff-status-update-actions"
          disabled={!canChangeStatus}
        >
          <StatusUpdateSection
            allowanceOverrideReason={model.allowanceOverrideReason}
            hasStatusChanged={model.hasStatusChanged}
            note={model.note}
            renderedStatusOptions={model.renderedStatusOptions}
            requiresAcceptedRecoveryAgreement={model.requiresAcceptedRecoveryAgreement}
            requiresAcceptedRecoveryCollectionPath={model.requiresAcceptedRecoveryCollectionPath}
            requiresAcceptedRecoveryDecision={model.requiresAcceptedRecoveryDecision}
            requiresCommercialScopeRestriction={model.requiresCommercialScopeRestriction}
            requiresMatterAllowanceGuard={model.requiresMatterAllowanceGuard}
            resolvedCommercialScope={model.resolvedCommercialScope}
            status={model.status}
            onStatusUpdate={model.handleStatusUpdate}
            statusSaveUnconfirmed={model.statusSaveUnconfirmed}
            onHistoryChecked={model.acknowledgeStatusHistory}
            setAllowanceOverrideReason={model.setAllowanceOverrideReason}
            setNote={model.setNote}
            setStatus={model.setStatus}
          />
        </fieldset>
      </div>
    </ClaimActionPanelProvider>
  );
}
