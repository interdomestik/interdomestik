import {
  correctCorrespondenceObservationInputSchema,
  recordCorrespondenceObservationInputSchema,
  recordOutboundCorrespondenceInputSchema,
  recordOutboundCorrespondenceWithProofInputSchema,
} from '@interdomestik/domain-claims/claims/correspondence';
import { z } from 'zod';

// The transport bounds proof text. The commands parse the full input, including
// the rules for visible text, evidence provenance and sharing attestations.
const observation = recordCorrespondenceObservationInputSchema.shape;
const correction = correctCorrespondenceObservationInputSchema.shape;
const proof = recordOutboundCorrespondenceWithProofInputSchema.shape.recipientProof.shape;

export const proofReadInput = z.strictObject({
  claimId: observation.claimId,
  correspondenceId: observation.correspondenceId,
});
const eventFields = {
  ...proofReadInput.shape,
  correlationId: observation.correlationId,
  eventAt: observation.eventAt,
};

export const outboundProofInput = z.strictObject({
  ...recordOutboundCorrespondenceInputSchema.shape,
  recipientProof: z.strictObject({
    destination: z.string().max(500),
    addressSource: proof.addressSource,
    sourceReference: z.string().max(1000),
  }),
});

export const proofObservationInput = z.strictObject({
  ...eventFields,
  kind: observation.kind,
  attestation: z.string().max(4000),
  evidence: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('document'),
      documentId: observation.evidence.options[0].shape.documentId,
    }),
    z.strictObject({ kind: z.literal('reference'), receiptReference: z.string().max(200) }),
  ]),
});

export const proofCorrectionInput = z.strictObject({
  ...eventFields,
  correctsId: correction.correctsId,
  reason: z.string().max(2000),
});
