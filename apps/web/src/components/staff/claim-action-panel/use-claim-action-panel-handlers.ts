'use client';

import {
  type ClaimEscalationAgreementSnapshot,
  type ClaimStatus,
  type EscalationDecisionNextStatus,
  type PaymentAuthorizationState,
  type RecoveryDeclineReasonCode,
  type RecoveryDecisionSnapshot,
  saveClaimEscalationAgreement,
  saveRecoveryDecision,
  saveSuccessFeeCollection,
  type SuccessFeeCollectionSnapshot,
  updateClaimStatus,
} from '@/actions/staff-claims.core';
import { useState, type MutableRefObject } from 'react';
import { toast } from 'sonner';

import type { AssignmentOption } from './assignment-helpers';
import { saveStaffAssignment } from './save-staff-assignment';
import type { TranslateFn } from './format-helpers';

type UseClaimActionPanelHandlersParams = {
  allowanceOverrideReason: string;
  assignmentOptions: ReadonlyArray<AssignmentOption>;
  assignmentExitHref?: string;
  claimId: string;
  decisionExplanation: string;
  decisionNextStatus: EscalationDecisionNextStatus;
  decisionReason: string;
  decisionSaveKeyRef: MutableRefObject<string | null>;
  declineReasonCode: RecoveryDeclineReasonCode | '';
  deductionPath: string;
  feePercentage: string;
  hasValidRecoveredAmount: boolean;
  legalActionCapPercentage: string;
  minimumFee: string;
  note: string;
  parsedRecoveredAmount: number;
  paymentAuthorizationState: PaymentAuthorizationState;
  recoveryDecision: RecoveryDecisionSnapshot;
  refresh: () => void;
  selectedAssigneeId: string;
  setAllowanceOverrideReason: (value: string) => void;
  setDeclineReasonCode: (value: RecoveryDeclineReasonCode | '') => void;
  setNote: (value: string) => void;
  setSavedAgreement: (value: ClaimEscalationAgreementSnapshot | null) => void;
  setSavedRecoveryDecision: (value: RecoveryDecisionSnapshot) => void;
  setSavedSuccessFeeCollection: (value: SuccessFeeCollectionSnapshot | null) => void;
  setStatus: (value: ClaimStatus) => void;
  staffId: string;
  startTransition: (callback: () => void) => void;
  status: ClaimStatus;
  t: TranslateFn;
  termsVersion: string;
  agreementSaveKeyRef: MutableRefObject<string | null>;
};

export function useClaimActionPanelHandlers({
  allowanceOverrideReason,
  assignmentOptions,
  assignmentExitHref,
  claimId,
  decisionExplanation,
  decisionNextStatus,
  decisionReason,
  decisionSaveKeyRef,
  declineReasonCode,
  deductionPath,
  feePercentage,
  hasValidRecoveredAmount,
  legalActionCapPercentage,
  minimumFee,
  note,
  parsedRecoveredAmount,
  paymentAuthorizationState,
  recoveryDecision,
  refresh,
  selectedAssigneeId,
  setAllowanceOverrideReason,
  setDeclineReasonCode,
  setNote,
  setSavedAgreement,
  setSavedRecoveryDecision,
  setSavedSuccessFeeCollection,
  setStatus,
  staffId,
  startTransition,
  status,
  t,
  termsVersion,
  agreementSaveKeyRef,
}: UseClaimActionPanelHandlersParams) {
  const [statusSaveUnconfirmed, setStatusSaveUnconfirmed] = useState(false);
  type Action = 'assignment' | 'decision' | 'agreement' | 'status';
  const [failures, setFailures] = useState<Partial<Record<Action, string>>>({});
  function recordFailure(action: Action, message?: string) {
    setFailures(previous => ({ ...previous, [action]: message }));
  }
  function showFailure(action: Action, message?: string) {
    recordFailure(action, message ?? t('staff_actions.error.title'));
    toast.error(t('staff_actions.error.title'), { description: message });
  }
  const handleAssign = () =>
    startTransition(async () => {
      const error = await saveStaffAssignment({
        assignmentOptions,
        assignmentExitHref,
        claimId,
        refresh,
        selectedAssigneeId,
        staffId,
        t,
      });
      recordFailure('assignment', error);
    });

  const handleAgreementSave = () => {
    startTransition(async () => {
      const idempotencyKey = agreementSaveKeyRef.current ?? crypto.randomUUID();
      agreementSaveKeyRef.current = idempotencyKey;
      try {
        const result = await saveClaimEscalationAgreement({
          claimId,
          decisionNextStatus,
          decisionReason: decisionReason.trim(),
          feePercentage: Number(feePercentage),
          idempotencyKey,
          legalActionCapPercentage: Number(legalActionCapPercentage),
          minimumFee,
          paymentAuthorizationState,
          termsVersion: termsVersion.trim(),
        });

        if (result.success) {
          recordFailure('agreement');
          toast.success(t('staff_actions.success.title'), {
            description: t('staff_actions.success.agreement_saved'),
          });
          setSavedAgreement(result.data ?? null);
          refresh();
        } else {
          showFailure('agreement', result.error);
        }
      } finally {
        agreementSaveKeyRef.current = null;
      }
    });
  };

  const handleAcceptRecoveryDecision = () => {
    startTransition(async () => {
      const idempotencyKey = decisionSaveKeyRef.current ?? crypto.randomUUID();
      decisionSaveKeyRef.current = idempotencyKey;
      try {
        const result = await saveRecoveryDecision({
          claimId,
          decisionType: 'accepted',
          explanation: decisionExplanation.trim() || undefined,
          idempotencyKey,
        });

        if (result.success) {
          recordFailure('decision');
          toast.success(t('staff_actions.success.title'), {
            description: t('staff_actions.success.recovery_accepted'),
          });
          setSavedRecoveryDecision(result.data ?? recoveryDecision);
          setDeclineReasonCode('');
          refresh();
        } else {
          showFailure('decision', result.error);
        }
      } finally {
        decisionSaveKeyRef.current = null;
      }
    });
  };

  const handleDeclineRecoveryDecision = () => {
    if (!declineReasonCode) {
      return;
    }

    startTransition(async () => {
      const result = await updateClaimStatus(
        claimId,
        'rejected',
        undefined,
        true,
        undefined,
        declineReasonCode,
        decisionExplanation.trim() || undefined
      );

      if (result.success) {
        recordFailure('decision');
        toast.success(t('staff_actions.success.title'), {
          description: t('staff_actions.success.recovery_declined'),
        });
        setStatus('rejected');
        refresh();
      } else {
        showFailure('decision', result.error);
      }
    });
  };

  const handleStatusUpdate = () => {
    if (statusSaveUnconfirmed) return;
    startTransition(async () => {
      const trimmedNote = note.trim();
      const trimmedAllowanceOverrideReason = allowanceOverrideReason.trim();
      let result: Awaited<ReturnType<typeof updateClaimStatus>>;

      try {
        result = await updateClaimStatus(
          claimId,
          status,
          trimmedNote || undefined,
          true,
          trimmedAllowanceOverrideReason || undefined
        );
      } catch {
        setStatusSaveUnconfirmed(true);
        showFailure('status', t('staff_actions.error.status_save_unconfirmed'));
        return;
      }

      if (result.success) {
        recordFailure('status');
        toast.success(t('staff_actions.success.title'), {
          description: t('staff_actions.success.status_updated'),
        });
        setNote('');
        setAllowanceOverrideReason('');
        refresh();
      } else {
        showFailure('status', result.error);
      }
    });
  };

  const handleSuccessFeeCollectionSave = () => {
    if (!hasValidRecoveredAmount) {
      showFailure('agreement', t('staff_actions.validation.recovered_amount_positive'));
      return;
    }

    startTransition(async () => {
      const result = await saveSuccessFeeCollection({
        claimId,
        deductionAllowed: deductionPath === 'allowed',
        recoveredAmount: parsedRecoveredAmount,
      });

      if (result.success) {
        recordFailure('agreement');
        toast.success(t('staff_actions.success.title'), {
          description: t('staff_actions.success.collection_saved'),
        });
        setSavedSuccessFeeCollection(result.data ?? null);
        refresh();
      } else {
        showFailure('agreement', result.error);
      }
    });
  };

  return {
    failures,
    statusSaveUnconfirmed,
    acknowledgeStatusHistory: () => setStatusSaveUnconfirmed(false),
    handleAcceptRecoveryDecision,
    handleAgreementSave,
    handleAssign,
    handleDeclineRecoveryDecision,
    handleStatusUpdate,
    handleSuccessFeeCollectionSave,
  };
}
