import { sql } from '@interdomestik/database';
import type { ClaimStatus } from '@interdomestik/database/constants';

import type { RecoveryInvariantEvidence } from './recovery-invariants';
import {
  evaluateTransitionEvidence,
  evidenceSummary,
  type TransitionEvidenceProof,
} from './transition-evidence';
import { claimDocumentVersionReferenceSql } from './transition-evidence-document-digest';
import type { ClaimTransitionContext } from './transition-guard';
import type { TransitionTx } from './transition-side-effects';

function hasAcceptedFeeEvidence(evidence: RecoveryInvariantEvidence | null): boolean {
  return Boolean(
    evidence?.acceptedAt && evidence.signedAt && evidence.paymentAuthorizationState === 'authorized'
  );
}

export async function lockTransitionEvidence(
  tx: TransitionTx,
  params: { claimId: string; tenantId: string }
): Promise<TransitionEvidenceProof[]> {
  // A vehicle proof that names a source document is valid only while that document still has the
  // version that was reviewed: its recorded reference must equal the digest of the current
  // document row (a missing document never matches). The office command always records one, so a
  // vehicle proof with a document but no matching reference is refused. Other evidence types and
  // rows without a source document keep their original semantics.
  const rows = await tx.execute<TransitionEvidenceProof>(sql`
    select
      "claim_transition_evidence"."id",
      "claim_transition_evidence"."evidence_status" as "evidenceStatus",
      "claim_transition_evidence"."evidence_type" as "evidenceType"
    from "claim_transition_evidence"
    left join "claim_documents"
      on "claim_documents"."id" = "claim_transition_evidence"."source_document_id"
      and "claim_documents"."tenant_id" = "claim_transition_evidence"."tenant_id"
      and "claim_documents"."claim_id" = "claim_transition_evidence"."claim_id"
    where coalesce("claim_transition_evidence"."access_tenant_id", "claim_transition_evidence"."tenant_id") = ${params.tenantId}
      and "claim_transition_evidence"."claim_id" = ${params.claimId}
      and "claim_transition_evidence"."evidence_status" <> 'revoked'
      and (
        "claim_transition_evidence"."source_document_id" is null
        or "claim_transition_evidence"."evidence_type" not in ('vehicle_valuation_delta', 'service_consent')
        or "claim_transition_evidence"."reference_id" = ${claimDocumentVersionReferenceSql()}
      )
    order by "claim_transition_evidence"."evidence_type" asc,
      "claim_transition_evidence"."recorded_at" desc, "claim_transition_evidence"."id" desc
    for update of "claim_transition_evidence"
  `);

  return rows;
}

export function transitionEvidenceGuardContext(params: {
  claimCategory?: string | null;
  evidence: RecoveryInvariantEvidence | null;
  proofs: readonly TransitionEvidenceProof[];
  toStatus: ClaimStatus;
}): Pick<ClaimTransitionContext, 'transitionEvidenceRejection' | 'transitionEvidenceSummary'> {
  return {
    transitionEvidenceRejection: evaluateTransitionEvidence({
      acceptedFeeEvidence: hasAcceptedFeeEvidence(params.evidence),
      claimCategory: params.claimCategory,
      proofs: params.proofs,
      toStatus: params.toStatus,
    }),
    transitionEvidenceSummary: evidenceSummary(params.proofs),
  };
}
