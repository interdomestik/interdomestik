import { z } from 'zod';
import {
  registerClaimInput,
  registerId,
  registerText,
  registerTimestamp,
  registerUuid,
} from './case-register-input';

// The same two character sets as the checks of migration 0132, so refused text is a typed failure.
const visible = new RegExp(
  String.raw`[^\u0001-\u0020\u007F-\u00A0\u00AD\u034F\u061C\u115F\u1160\u1680\u17B4\u17B5\u180B-\u180F\u2000-\u200F\u2028-\u202F\u205F-\u206F\u2800\u3000\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{13430}-\u{1343F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]`,
  'u'
);
const hidden = new RegExp(
  String.raw`[\u0001-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u2028-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0\uFFF0-\uFFFB\u{13430}-\u{1343F}\u{1BCA0}-\u{1BCA3}\u{1D173}-\u{1D17A}\u{E0000}-\u{E0FFF}]`,
  'u'
);
const proofText = (maxLength: number) => registerText(maxLength).regex(visible);
const proofReference = (maxLength: number) =>
  proofText(maxLength).refine(value => !hidden.test(value));

export const recipientProofInput = z.strictObject({
  destination: proofText(500),
  addressSource: z.enum(['policy_or_contract', 'official_register', 'earlier_reply']),
  sourceReference: proofReference(1000),
});

export const recipientProofQuery = registerClaimInput
  .extend({ correspondenceId: registerUuid })
  .strict();
const eventInput = recipientProofQuery.extend({
  correlationId: registerUuid,
  eventAt: registerTimestamp,
});
const evidenceInput = z.union([
  z.strictObject({ documentId: registerId }),
  z.strictObject({ receiptReference: proofReference(200) }),
]);

export const recordCorrespondenceObservationInputSchema = eventInput.extend({
  kind: z.enum(['delivered', 'acknowledged']),
  evidence: evidenceInput,
  attestation: proofText(4000),
});

export const correctCorrespondenceObservationInputSchema = eventInput.extend({
  correctsId: registerUuid,
  reason: proofText(2000),
});

export type Observation = z.infer<typeof recordCorrespondenceObservationInputSchema>;
export type Correction = z.infer<typeof correctCorrespondenceObservationInputSchema>;
