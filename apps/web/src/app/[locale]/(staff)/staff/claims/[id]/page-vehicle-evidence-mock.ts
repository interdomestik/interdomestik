import { vi } from 'vitest';

export const readAssignedVehicleTransitionEvidence = vi.fn(() => Promise.resolve([]));
export const readAssignedVehicleCandidateDocuments = vi.fn((): Promise<unknown[]> =>
  Promise.resolve([])
);
export const recordVehicleTransitionEvidence = vi.fn();
export const invalidateVehicleTransitionEvidence = vi.fn();
