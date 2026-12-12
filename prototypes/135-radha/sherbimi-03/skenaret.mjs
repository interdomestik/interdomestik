import { evaluateInjuryCategoryPrecheck } from './injury-category.mjs';

export const packVersion = 'SVC03-MK-PROVË · 0.1';
export const cases = {
  '01': null,
  '02': 'serious',
  '03': 'minor',
  '04': 'conflict',
  '05': 'uncertain',
  '06': 'permanent',
  '07': 'death',
};

export function reviewSample(id, consent) {
  if (consent !== true) return { kind: 'blocked' };
  if (!Object.hasOwn(cases, id)) return { kind: 'review', reason: 'uncertain' };

  const reason = cases[id];
  const scenario = 'traffic_collision';
  const participantRole = 'member_driver';
  const ruleFamily = 'injury_category_precheck';
  const rule = evaluateInjuryCategoryPrecheck({
    zone: 'member',
    applicableJurisdictionCountry: 'MK',
    incidentCountry: 'MK',
    scenario,
    participantRole,
    requestedRuleFamily: ruleFamily,
    now: new Date('2026-12-04T12:00:00Z'),
    sensitiveHealthEvidence: true,
    medicalDocumentConsentRecorded: consent,
    article9ExplicitConsentRecorded: consent,
    rules: [{
      country: 'MK', scenario, participantRole, ruleFamily,
      metadata: { country: 'MK', sourceReference: packVersion, owner: 'prototype', lastReviewed: '2026-12-04', confidence: 1 },
      requiresProfessionalReview: reason !== null,
      categoryCodes: ['soft_tissue_reported'],
      severityBand: 'minor_reported',
      evidenceReferences: [{
        kind: 'document_reference', referenceId: 'SVC03-SAMPLE', sourceReference: packVersion,
        lastReviewed: '2026-12-04', confidence: 1,
      }],
    }],
  });

  return rule.ready ? { kind: 'orientation' } : { kind: 'review', reason: reason ?? 'uncertain' };
}
