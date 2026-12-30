'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import {
  correctCorrespondenceObservation as correctObservation,
  readCorrespondenceRecipientProof as readProof,
  recordCorrespondenceObservation as recordObservation,
  recordOutboundCorrespondenceWithProof as recordOutbound,
} from '@interdomestik/domain-claims/claims/correspondence';
import { ROLES } from '@interdomestik/shared-auth';
import {
  outboundProofInput,
  proofCorrectionInput,
  proofObservationInput,
  proofReadInput,
} from './recipient-proof-input';
import { withoutParameters } from './register-failure';

function refusal(code: string) {
  if (code === 'forbidden') return actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  return actionFailure(code);
}

export const recordOutboundCorrespondenceWithProof = defineAction({
  name: 'staffClaims.recordOutboundCorrespondenceWithProof',
  basis: { kind: 'role', roles: [ROLES.staff] },
  subject: { type: 'claim', from: 'claimId' },
  input: outboundProofInput,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      recordOutbound(session, authority, input),
      'dispatch proof'
    );
    return result.ok ? { correspondenceId: result.correspondenceId } : refusal(result.code);
  },
});

export const recordCorrespondenceObservation = defineAction({
  name: 'staffClaims.recordCorrespondenceObservation',
  basis: { kind: 'role', roles: [ROLES.staff] },
  subject: { type: 'claim', from: 'claimId' },
  input: proofObservationInput,
  async handler({ evidence, ...input }, { authority, session }) {
    const result = await withoutParameters(
      recordObservation(session, authority, {
        ...input,
        evidence:
          evidence.kind === 'document'
            ? { documentId: evidence.documentId }
            : { receiptReference: evidence.receiptReference },
      }),
      'recipient observation'
    );
    return result.ok ? { observationId: result.observationId } : refusal(result.code);
  },
});

export const correctCorrespondenceObservation = defineAction({
  name: 'staffClaims.correctCorrespondenceObservation',
  basis: { kind: 'role', roles: [ROLES.staff] },
  subject: { type: 'claim', from: 'claimId' },
  input: proofCorrectionInput,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      correctObservation(session, authority, input),
      'recipient correction'
    );
    return result.ok ? { observationId: result.observationId } : refusal(result.code);
  },
});

export const readCorrespondenceRecipientProof = defineAction({
  name: 'staffClaims.readCorrespondenceRecipientProof',
  basis: { kind: 'role', roles: [ROLES.staff] },
  subject: { type: 'claim', from: 'claimId' },
  input: proofReadInput,
  async handler(input, { authority, session }) {
    const result = await withoutParameters(
      readProof(session, authority, input),
      'recipient proof read'
    );
    if (!result.ok) return refusal(result.code);
    if (result.state === 'unknown') {
      return { state: result.state, correspondenceId: result.correspondenceId };
    }
    const { proof } = result;
    return {
      state: result.state,
      correspondenceId: input.correspondenceId,
      destination: proof.destination,
      addressSource: proof.addressSource,
      sourceReference: proof.sourceReference,
      occurredAt: result.occurredAt.toISOString(),
      manifest: result.manifest.map(({ documentId, uploadedAt }) => ({
        documentId,
        uploadedAt: uploadedAt.toISOString(),
      })),
      observations: result.observations.map(row => ({
        id: row.id,
        kind: row.kind,
        eventAt: row.eventAt.toISOString(),
        evidenceDocumentId: row.evidenceDocumentId,
        receiptReference: row.receiptReference,
        attestation: row.attestation,
        correctsId: row.correctsId,
        correctionReason: row.correctionReason,
        active: row.id === proof.activeAcknowledgedId || row.id === proof.activeDeliveredId,
      })),
    };
  },
});
