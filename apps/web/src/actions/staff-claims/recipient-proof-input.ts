import { recordOutboundCorrespondenceInputSchema } from '@interdomestik/domain-claims/claims/correspondence';
import { z } from 'zod';

// The transport bounds proof text. The commands parse the full input, including
// the rules for visible text, evidence provenance and sharing attestations.
export const proofReadInput = z.strictObject({
  claimId: recordOutboundCorrespondenceInputSchema.shape.claimId,
  correspondenceId: z.uuid(),
});
const eventFields = {
  ...proofReadInput.shape,
  correlationId: recordOutboundCorrespondenceInputSchema.shape.correlationId,
  eventAt: recordOutboundCorrespondenceInputSchema.shape.occurredAt,
};

export const outboundProofInput = recordOutboundCorrespondenceInputSchema.extend({
  recipientProof: z.strictObject({
    destination: z.string().max(500),
    addressSource: z.enum(['policy_or_contract', 'official_register', 'earlier_reply']),
    sourceReference: z.string().max(1000),
  }),
});

export const proofObservationInput = z.strictObject({
  ...eventFields,
  kind: z.enum(['delivered', 'acknowledged']),
  attestation: z.string().max(4000),
  evidence: z.discriminatedUnion('kind', [
    z.strictObject({
      kind: z.literal('document'),
      documentId: z
        .string()
        .min(1)
        .refine(value => !value.includes('\u0000')),
    }),
    z.strictObject({ kind: z.literal('reference'), receiptReference: z.string().max(200) }),
  ]),
});

export const proofCorrectionInput = z.strictObject({
  ...eventFields,
  correctsId: z.uuid(),
  reason: z.string().max(2000),
});
