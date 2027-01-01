'use server';

import { LOCALES } from '@/i18n/locales';
import { actionNormalizers, defineAction } from '@/lib/safe-action';
import {
  saveNoFeeEvidenceCore as saveNoFeeEvidenceCommand,
  saveNoFeeEvidenceInputSchema,
} from '@interdomestik/domain-claims/staff-claims/save-no-fee-evidence';
import { ROLES } from '@interdomestik/shared-auth';
import { revalidatePath } from 'next/cache';

import { assignClaimCore } from './staff-claims/assign';
import { getActionContext } from './staff-claims/context';
import { saveClaimEscalationAgreementCore } from './staff-claims/save-escalation-agreement.core';
import { noFeeEvidenceFailure } from './staff-claims/save-no-fee-evidence.core';
import { saveRecoveryDecisionCore } from './staff-claims/save-recovery-decision.core';
import { saveSuccessFeeCollectionCore } from './staff-claims/save-success-fee-collection.core';
import type {
  ActionResult,
  ClaimEscalationAgreementSnapshot,
  ClaimStatus,
  RecoveryDecisionSnapshot,
  RecoveryDeclineReasonCode,
  SaveClaimEscalationAgreementInput,
  SaveNoFeeEvidenceInput,
  SaveRecoveryDecisionInput,
  SaveSuccessFeeCollectionInput,
  SuccessFeeCollectionSnapshot,
} from './staff-claims/types';
import { updateClaimStatusCore } from './staff-claims/update-status';

export type {
  ActionResult,
  AcceptedRecoveryPrerequisitesSnapshot,
  ClaimEscalationAgreementSnapshot,
  ClaimStatus,
  EscalationDecisionNextStatus,
  NoFeeEvidenceReadBack,
  NoFeeEvidenceReasonCode,
  RecoveryDecisionSnapshot,
  RecoveryDeclineReasonCode,
  PaymentAuthorizationState,
  SaveClaimEscalationAgreementInput,
  SaveRecoveryDecisionInput,
  SaveSuccessFeeCollectionInput,
  SuccessFeeCollectionSnapshot,
} from './staff-claims/types';

/**
 * Assign a claim to a staff member on the staff surface.
 */
export async function assignClaim(claimId: string, staffId?: string | null): Promise<ActionResult> {
  return assignClaimCore({ claimId, staffId });
}

/**
 * Update claim status and optionally add a history note
 */
export async function updateClaimStatus(
  claimId: string,
  newStatus: ClaimStatus,
  note?: string,
  isPublicChange: boolean = true,
  allowanceOverrideReason?: string,
  declineReasonCode?: RecoveryDeclineReasonCode,
  decisionExplanation?: string
): Promise<ActionResult> {
  return updateClaimStatusCore({
    allowanceOverrideReason,
    claimId,
    declineReasonCode,
    decisionExplanation,
    toStatus: newStatus,
    note,
    isPublicNote: isPublicChange,
  });
}

export async function saveRecoveryDecision(
  input: SaveRecoveryDecisionInput & { idempotencyKey?: string }
): Promise<ActionResult<RecoveryDecisionSnapshot>> {
  const { session, authority, requestHeaders } = await getActionContext();
  return saveRecoveryDecisionCore({
    ...input,
    authority,
    requestHeaders,
    session,
  });
}

export async function saveClaimEscalationAgreement(
  input: SaveClaimEscalationAgreementInput & { idempotencyKey?: string }
): Promise<ActionResult<ClaimEscalationAgreementSnapshot>> {
  const { session, authority, requestHeaders } = await getActionContext();
  return saveClaimEscalationAgreementCore({
    ...input,
    authority,
    requestHeaders,
    session,
  });
}

export async function saveSuccessFeeCollection(
  input: SaveSuccessFeeCollectionInput
): Promise<ActionResult<SuccessFeeCollectionSnapshot>> {
  const { session, authority, requestHeaders } = await getActionContext();
  return saveSuccessFeeCollectionCore({
    ...input,
    authority,
    requestHeaders,
    session,
  });
}

/** Staff record why an assigned case closes as resolved without a success fee (R-05 wrapper). */
const saveNoFeeEvidenceCore = defineAction({
  name: 'staffClaims.saveNoFeeEvidence',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: saveNoFeeEvidenceInputSchema.extend({
    claimId: saveNoFeeEvidenceInputSchema.shape.claimId.check(actionNormalizers.trim),
  }),
  subject: { type: 'claim', from: 'claimId' },
  async handler(input, { authority }) {
    const result = await saveNoFeeEvidenceCommand(authority, input);
    if (!result.ok) return noFeeEvidenceFailure(result.code);
    try {
      const { claimId } = input;
      for (const locale of LOCALES) {
        revalidatePath(`/${locale}/staff/claims/${claimId}`);
      }
    } catch (error) {
      console.error('Staff claim refresh failed after commit', error);
    }
    return result.evidence;
  },
});

/**
 * Record why an assigned case closes as resolved without a success fee. The wrapper admits staff
 * only, takes the actor, tenant and branch from the session and refuses any input beyond
 * claimId and reasonCode.
 */
export async function saveNoFeeEvidence(
  input: SaveNoFeeEvidenceInput
): ReturnType<typeof saveNoFeeEvidenceCore> {
  return saveNoFeeEvidenceCore(input);
}
