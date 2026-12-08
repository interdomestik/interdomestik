import { statusEnum } from '@interdomestik/database/schema';
import type { PaymentAuthorizationState } from '@interdomestik/domain-recovery';
import type { CommercialEscalationReason } from '../claims/commercial-launch-scope';

export {
  PAYMENT_AUTHORIZATION_STATES,
  SUCCESS_FEE_COLLECTION_METHODS,
  type PaymentAuthorizationState,
  type SaveSuccessFeeCollectionInput,
  type SuccessFeeCollectionMethod,
  type SuccessFeeCollectionSnapshot,
} from '@interdomestik/domain-recovery';

export type ClaimStatus = (typeof statusEnum.enumValues)[number];
export const ESCALATION_DECISION_NEXT_STATUSES = ['negotiation', 'court'] as const;
export type EscalationDecisionNextStatus = (typeof ESCALATION_DECISION_NEXT_STATUSES)[number];
export const RECOVERY_DECISION_TYPES = ['accepted', 'declined'] as const;
export type RecoveryDecisionType = (typeof RECOVERY_DECISION_TYPES)[number];
export type RecoveryDecisionStatus = RecoveryDecisionType | 'pending';
export const RECOVERY_DECLINE_REASON_CODES = [
  'guidance_only_scope',
  'insufficient_evidence',
  'no_monetary_recovery_path',
  'counterparty_unidentified',
  'time_limit_risk',
  'conflict_or_integrity_concern',
] as const;
export type RecoveryDeclineReasonCode = (typeof RECOVERY_DECLINE_REASON_CODES)[number];
export const NO_FEE_EVIDENCE_REASON_CODES = [
  'no_recovery',
  'not_billable_under_recovery_scope',
] as const;
export type NoFeeEvidenceReasonCode = (typeof NO_FEE_EVIDENCE_REASON_CODES)[number];
export type {
  NoFeeEvidenceReadBack,
  SaveNoFeeEvidenceInput,
  SaveNoFeeEvidenceResult,
} from './save-no-fee-evidence';
export type MemberRecoveryDeclineReasonCode =
  Exclude<RecoveryDeclineReasonCode, 'conflict_or_integrity_concern'> | 'other';
export type CommercialHandlingScopeSnapshot = {
  claimCategory: string | null;
  decisionReason: CommercialEscalationReason;
  enforcementError: string | null;
  isEligible: boolean;
  staffDescription: string;
  staffLabel: string;
};

export type RecoveryDecisionSnapshot = {
  status: RecoveryDecisionStatus;
  decidedAt: string | null;
  explanation: string | null;
  declineReasonCode: RecoveryDeclineReasonCode | null;
  staffLabel: string;
  memberLabel: string | null;
  memberDescription: string | null;
};

type MemberRecoveryDecisionCopy = {
  title: string;
  description: string | null;
};
export type MemberSafeRecoveryDecisionSnapshot =
  | (MemberRecoveryDecisionCopy & { status: 'accepted'; declineReasonCode?: null })
  | (MemberRecoveryDecisionCopy & {
      status: 'declined';
      declineReasonCode: MemberRecoveryDeclineReasonCode;
    });

export type ClaimEscalationAgreementSnapshot = {
  claimId: string;
  decisionNextStatus: EscalationDecisionNextStatus | null;
  decisionReason: string | null;
  feePercentage: number;
  minimumFee: string;
  legalActionCapPercentage: number;
  paymentAuthorizationState: PaymentAuthorizationState;
  termsVersion: string;
  signedAt: string | null;
  acceptedAt: string | null;
};

export type AcceptedRecoveryPrerequisitesSnapshot = {
  agreementReady: boolean;
  canMoveForward: boolean;
  collectionPathReady: boolean;
  commercialScope: CommercialHandlingScopeSnapshot;
  isAcceptedRecoveryDecision: boolean;
};

export type SaveClaimEscalationAgreementInput = {
  claimId: string;
  decisionNextStatus: EscalationDecisionNextStatus;
  decisionReason: string;
  feePercentage: number;
  minimumFee: number | string;
  legalActionCapPercentage: number;
  paymentAuthorizationState: PaymentAuthorizationState;
  termsVersion: string;
};

export type SaveRecoveryDecisionInput =
  | {
      claimId: string;
      decisionType: 'accepted';
      explanation?: string;
    }
  | {
      claimId: string;
      decisionType: 'declined';
      declineReasonCode: RecoveryDeclineReasonCode;
      explanation?: string;
    };

export type ActionResult<T = void> = {
  success: boolean;
  error?: string;
  data?: T;
};
