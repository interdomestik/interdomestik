import { evaluateInvalidityReview } from './invalidity-review.mjs';

export const tableVersion = 'MK-PROVË · v0.1';
const date = '2026-12-04';
const required = ['policy', 'table', 'treatment', 'clinical', 'priorInjury', 'priorVehicle'];

export const cases = {
  gati: { evidence: required, reviewer: 'qualified', disposition: 'pending' },
  paPolice: { evidence: required.filter(key => key !== 'policy') },
  paTabele: { evidence: required.filter(key => key !== 'table') },
  trajtim: { evidence: required.filter(key => key !== 'treatment') },
  paRaport: { evidence: required.filter(key => key !== 'clinical') },
  paParakushte: { evidence: required.filter(key => key !== 'priorVehicle') },
  paShqyrtues: { evidence: required, disposition: 'unassigned' },
  plotesim: { evidence: required, reviewer: 'qualified', disposition: 'returned' },
};

const prerequisite = (packType, statusCode) => ({
  packType, packId: 'S05-' + packType, referenceId: 'PROVE-' + packType, statusCode,
  sourceReference: tableVersion, lastReviewed: date, confidence: 1,
});

export function prepareReview(id, access, consent) {
  if (access !== true || consent !== true || !Object.hasOwn(cases, id)) return { kind: 'blocked' };
  const item = cases[id];
  const missing = required.filter(key => !item.evidence.includes(key));
  const base = { evidence: item.evidence, table: item.evidence.includes('table') ? tableVersion : null };
  if (missing.length) return { ...base, kind: 'missing', missing };

  const scenario = 'traffic_injury_invalidity';
  const participantRole = 'member_driver';
  const ruleFamily = 'invalidity_review';
  const readiness = evaluateInvalidityReview({
    zone: 'member', applicableJurisdictionCountry: 'MK', incidentCountry: 'MK',
    memberResidenceCountry: 'MK', treatmentCountry: 'MK', vehicleRegistrationCountry: 'MK', insurerCountry: 'MK',
    scenario, participantRole, requestedRuleFamily: ruleFamily, now: new Date(date + 'T12:00:00Z'),
    medicalDocumentConsentRecorded: consent,
    article9ExplicitConsentRecorded: consent,
    documentProcessingConsentRecorded: consent,
    prerequisiteReferences: [
      prerequisite('injury_category', 'injury_category_reference_present'),
      prerequisite('vehicle_damage', 'vehicle_damage_reference_present'),
    ],
    rules: [{
      country: 'MK', scenario, participantRole, ruleFamily,
      metadata: { country: 'MK', sourceReference: tableVersion, owner: 'prototype', lastReviewed: date, confidence: 1 },
      reviewReasonCodes: ['functional_limitation_review_required'],
      prerequisiteStatusCodes: ['medical_document_reference_present'],
      evidenceReferences: [{
        kind: 'document_reference', referenceId: 'PROVE-S05-RAPORTI', sourceReference: tableVersion,
        lastReviewed: date, confidence: 1, documentSensitivityClass: 'sensitive_health',
        processingPurpose: 'invalidity_review',
      }],
    }],
  });
  if (!readiness.ready) return { ...base, kind: 'held', readiness: readiness.kind };

  return { ...base, kind: item.disposition, reviewer: item.reviewer, readiness: readiness.kind };
}
