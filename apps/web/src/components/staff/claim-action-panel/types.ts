import type {
  AcceptedRecoveryPrerequisitesSnapshot,
  ClaimEscalationAgreementSnapshot,
  ClaimStatus,
  NoFeeEvidenceReadBack,
  RecoveryDecisionSnapshot,
  SuccessFeeCollectionSnapshot,
} from '@/actions/staff-claims.core';

import type { AssignmentOption } from './assignment-helpers';

export interface ClaimActionPanelProps {
  readonly acceptedRecoveryPrerequisites: AcceptedRecoveryPrerequisitesSnapshot;
  readonly claimId: string;
  readonly recoveryDecision: RecoveryDecisionSnapshot;
  readonly commercialAgreement: ClaimEscalationAgreementSnapshot | null;
  readonly successFeeCollection: SuccessFeeCollectionSnapshot | null;
  /** Recorded no-fee reason and date; read only for the claim's assigned staff member. */
  readonly noFeeEvidence?: NoFeeEvidenceReadBack | null;
  readonly currentStatus: string;
  readonly staffId: string;
  readonly assigneeId: string | null;
  readonly assignmentOptions: ReadonlyArray<AssignmentOption>;
  readonly currentAssigneeLabel?: string | null;
  /** Optional presentation-only density. Omitted (default) keeps the existing panel spacing. */
  readonly disclosed?: boolean;
  readonly assignmentGuidance?: React.ReactNode;
  readonly workspace?: Readonly<{
    assignmentLabel: string;
    statusLabel: string;
    agreementLabel: string;
    afterStatus: React.ReactNode;
    afterAgreement: React.ReactNode;
  }>;
  readonly density?: 'default' | 'compact';
  /** Route-owned navigation after a branchless sender assigns the case to another staff user. */
  readonly assignmentExitHref?: string;
}

export type ClaimStatusOption = {
  value: ClaimStatus;
  label: string;
};
