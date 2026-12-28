'use client';

import { StaffClaimSection } from '@/features/staff/claims/components/staff-claim-section';
import { Flag, Scale, UserPlus, Wallet } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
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

function ActionRow({
  enabled,
  children,
  error,
  ...section
}: ComponentProps<typeof StaffClaimSection> & {
  enabled: boolean;
  children: ReactNode;
  error?: string;
}) {
  return enabled ? (
    <StaffClaimSection {...section}>
      {children}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </StaffClaimSection>
  ) : (
    children
  );
}

export function ClaimActionPanel(props: ClaimActionPanelProps) {
  const model = useClaimActionPanelModel(props);
  const { t } = model.contextValue;
  const disclosed = props.disclosed === true;
  const failed = t('staff_actions.error.title');
  const densityClassName = props.density === 'compact' ? COMPACT_PANEL_CLASSNAME : 'p-6';
  // The server enforces the same rule: only the assignee changes the case; a status change may
  // also take over an unassigned case. Summaries stay visible; only the controls are disabled.
  const isAssignee = props.assigneeId === props.staffId;
  const canChangeStatus = isAssignee || props.assigneeId === null;
  // Same rule for the assignment: a colleague's assigned case is reassigned only by the office lead.
  const canChangeAssignment = canChangeStatus;

  const assignment = (
    <ActionRow
      enabled={disclosed}
      icon={UserPlus}
      label={props.workspace?.assignmentLabel ?? t('staff_actions.assignment.title')}
      summaryText={props.workspace && props.assigneeId ? props.currentAssigneeLabel : undefined}
      error={model.failures.assignment}
      notice={props.assigneeId === null ? t('staff_actions.assignment.unassigned') : undefined}
      childErrorLabel={failed}
    >
      <CommercialScopeRestrictionSection commercialScope={model.resolvedCommercialScope} />
      <div id={disclosed ? 'staff-case-assignment' : undefined}>
        {props.assignmentGuidance}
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
      </div>
    </ActionRow>
  );
  const agreement = (
    <fieldset
      className={disclosed ? 'm-0 min-w-0 space-y-3 border-0 p-0' : FIELDSET_CLASSNAME}
      data-testid="staff-assignee-case-actions"
      disabled={!isAssignee}
    >
      <ActionRow
        enabled={disclosed}
        icon={Scale}
        label={t('staff_actions.recovery_decision.title')}
        error={model.failures.decision}
        childErrorLabel={failed}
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
      </ActionRow>
      <ActionRow
        enabled={disclosed}
        icon={Wallet}
        label={t('staff_actions.escalation_agreement.title')}
        error={model.failures.agreement}
        childErrorLabel={failed}
      >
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
      </ActionRow>
    </fieldset>
  );
  const noFee = (
    <ActionRow
      enabled={disclosed}
      icon={Wallet}
      label={t('staff_actions.no_fee.title')}
      childErrorLabel={failed}
    >
      <NoFeeEvidenceSection
        canRecord={props.assigneeId === props.staffId}
        recordedEvidence={props.noFeeEvidence ?? null}
      />
    </ActionRow>
  );
  const status = (
    <ActionRow
      enabled={disclosed}
      icon={Flag}
      label={props.workspace?.statusLabel ?? t('staff_actions.status_update.title')}
      error={model.failures.status}
      childErrorLabel={failed}
    >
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
    </ActionRow>
  );
  return (
    <ClaimActionPanelProvider value={model.contextValue}>
      <div
        className={
          disclosed
            ? 'min-w-0 space-y-3'
            : `bg-white rounded-lg border shadow-sm space-y-6 ${densityClassName}`
        }
        data-testid="staff-claim-action-panel"
      >
        <h3 className={disclosed ? 'sr-only' : 'font-semibold text-lg'}>
          {model.contextValue.t('staff_actions.title')}
        </h3>

        {assignment}
        {props.workspace ? (
          <>
            {status}
            {props.workspace.afterStatus}
            <StaffClaimSection
              icon={Scale}
              label={props.workspace.agreementLabel}
              childErrorLabel={failed}
            >
              {agreement}
            </StaffClaimSection>
            {props.workspace.afterAgreement}
            {noFee}
          </>
        ) : (
          <>
            {agreement}
            {noFee}
            {status}
          </>
        )}
      </div>
    </ClaimActionPanelProvider>
  );
}
