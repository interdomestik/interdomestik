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
  // A vehicle proof counts only while it names a source document whose current version is the one
  // reviewed: the recorded reference must equal the digest of the current document row, and a
  // missing document, a missing reference or a proof without a document never matches (pre-0122
  // rows included). Other evidence types keep their original semantics. The source documents are
  // locked first, in id order and shared, and held to commit: a concurrent change to a covered fact
  // waits for this transition (or this transition sees the change and its persisted revocation),
  // so the digest checked below is the digest still current when the status is written. Writers
  // that change a document lock the document before the evidence row, as this does.
  await tx.execute(sql`
    select "claim_documents"."id"
    from "claim_documents"
    where "claim_documents"."tenant_id" = ${params.tenantId}
      and "claim_documents"."claim_id" = ${params.claimId}
      and "claim_documents"."id" in (
        select "claim_transition_evidence"."source_document_id"
        from "claim_transition_evidence"
        where coalesce("claim_transition_evidence"."access_tenant_id", "claim_transition_evidence"."tenant_id") = ${params.tenantId}
          and "claim_transition_evidence"."claim_id" = ${params.claimId}
          and "claim_transition_evidence"."evidence_status" <> 'revoked'
          and "claim_transition_evidence"."evidence_type" in ('vehicle_valuation_delta', 'service_consent')
          and "claim_transition_evidence"."source_document_id" is not null
      )
    order by "claim_documents"."id"
    for share
  `);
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
        "claim_transition_evidence"."evidence_type" not in ('vehicle_valuation_delta', 'service_consent')
        or (
          "claim_documents"."id" is not null
          and "claim_transition_evidence"."reference_id" = ${claimDocumentVersionReferenceSql()}
        )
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
