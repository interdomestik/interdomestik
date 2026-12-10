import { z } from 'zod';

const identifier = z.string().min(1).max(256).regex(/^\S+$/u);
// The version of the document the staff member was shown: the database digest of its recorded facts.
const documentVersion = z.string().regex(/^document-sha256:[0-9a-f]{64}$/u);

export const vehicleTransitionEvidenceKinds = [
  'vehicle_valuation_delta',
  'service_consent',
] as const;
export type VehicleTransitionEvidenceKind = (typeof vehicleTransitionEvidenceKinds)[number];

export const recordVehicleTransitionEvidenceInput = z.strictObject({
  action: z.literal('record'),
  claimId: identifier,
  kind: z.enum(vehicleTransitionEvidenceKinds),
  documentId: identifier,
  documentVersion,
  attested: z.literal(true),
});

export const invalidateVehicleTransitionEvidenceInput = z.strictObject({
  action: z.literal('invalidate'),
  claimId: identifier,
  evidenceId: identifier,
});

export const vehicleTransitionEvidenceInput = z.discriminatedUnion('action', [
  recordVehicleTransitionEvidenceInput,
  invalidateVehicleTransitionEvidenceInput,
]);
