import { z } from 'zod';

const identifier = z.string().min(1).max(256).regex(/^\S+$/u);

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
