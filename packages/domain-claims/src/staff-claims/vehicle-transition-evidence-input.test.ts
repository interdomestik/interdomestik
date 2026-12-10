import { describe, expect, it } from 'vitest';

import { vehicleTransitionEvidenceInput } from './vehicle-transition-evidence-input';

describe('vehicle evidence input', () => {
  const record = {
    action: 'record',
    claimId: 'case-a',
    kind: 'service_consent',
    documentId: 'doc-a',
    documentVersion: `document-sha256:${'a'.repeat(64)}`,
    attested: true,
  };

  it('accepts the two vehicle attestations and one invalidation command', () => {
    expect(vehicleTransitionEvidenceInput.safeParse(record).success).toBe(true);
    expect(
      vehicleTransitionEvidenceInput.safeParse({
        ...record,
        kind: 'vehicle_valuation_delta',
      }).success
    ).toBe(true);
    expect(
      vehicleTransitionEvidenceInput.safeParse({
        action: 'invalidate',
        claimId: 'case-a',
        evidenceId: 'proof-a',
      }).success
    ).toBe(true);
  });

  it.each([
    { ...record, kind: 'medical_consent' },
    { ...record, kind: 'poa_signed' },
    { ...record, attested: false },
    { ...record, attested: undefined },
    { ...record, evidenceStatus: 'signed' },
    { ...record, actorId: 'staff-other' },
    { ...record, tenantId: 'other-tenant' },
    { ...record, documentId: ' ' },
    { ...record, documentVersion: undefined },
    { ...record, documentVersion: 'document-sha256:abc' },
    { ...record, documentVersion: `document-sha256:${'A'.repeat(64)}` },
    { ...record, documentVersion: `sha256:${'a'.repeat(64)}` },
    { action: 'invalidate', claimId: 'case-a', evidenceId: 'proof-a', revokedAt: 'now' },
  ])('refuses unsupported proof conditions and caller-supplied authority', input => {
    expect(vehicleTransitionEvidenceInput.safeParse(input).success).toBe(false);
  });
});
