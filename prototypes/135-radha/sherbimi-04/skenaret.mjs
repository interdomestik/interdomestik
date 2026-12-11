import { evaluateVehicleDamagePrecheck } from './vehicle-damage.mjs';

export const packVersion = 'SVC04-MK-PROVË · 0.1';
export const phaseDefault = { prepare: 'para', inspect: 'inspektim', offer: 'oferta' };

const prepared = { phase: 'prepare', evidence: ['photos', 'incident'] };
const inspected = { phase: 'inspect', evidence: ['photos', 'inspection', 'estimate'] };
const offered = { phase: 'offer', evidence: ['inspection', 'estimate', 'writtenOffer'] };
export const fixtures = {
  para: prepared,
  inspektim: inspected,
  oferta: offered,
  paRaport: { ...inspected, evidence: ['photos', 'estimate'] },
  paOferte: { ...offered, evidence: ['inspection', 'estimate'] },
  tjeterFushe: { ...offered, incomparable: true },
  strukture: { ...inspected, risk: 'structural' },
  airbag: { ...prepared, risk: 'airbag' },
  humbje: { ...offered, risk: 'totalLoss' },
};

const expected = {
  prepare: ['photos', 'incident'],
  inspect: ['photos', 'inspection', 'estimate'],
  offer: ['inspection', 'estimate', 'writtenOffer'],
};

export const comparisonFields = ['parts', 'labor', 'paint', 'tax', 'deduction'];
const repair = { currency: 'MKD', basis: 'complete', parts: 27000, labor: 10500, paint: 6500, tax: 7920, deduction: 0 };
const offer = { currency: 'MKD', basis: 'complete', parts: 24500, labor: 9300, paint: 5200, tax: 7020, deduction: -2500 };

export function compareDocuments(left, right) {
  if (!left.currency || !left.basis || left.currency !== right.currency || left.basis !== right.basis ||
      comparisonFields.some(key => !Number.isSafeInteger(left[key]) || !Number.isSafeInteger(right[key]))) {
    return null;
  }
  const total = record => comparisonFields.reduce((sum, key) => sum + record[key], 0);
  const estimateTotal = total(left);
  const offerTotal = total(right);
  const difference = estimateTotal - offerTotal;
  if (![estimateTotal, offerTotal, difference].every(Number.isSafeInteger)) return null;
  return { currency: left.currency, estimateTotal, offerTotal, difference,
    lines: comparisonFields.map(key => ({ key, estimate: left[key], offer: right[key] })) };
}

export function evaluateFixture(id) {
  if (!Object.hasOwn(fixtures, id)) return { kind: 'review', reason: 'unavailable' };
  const item = fixtures[id];
  const { phase, evidence, risk } = item;
  const scenario = 'traffic_collision_damage';
  const participantRole = 'member_owner';
  const ruleFamily = 'vehicle_damage_precheck';
  const readiness = evaluateVehicleDamagePrecheck({
    zone: 'member',
    applicableJurisdictionCountry: 'MK',
    incidentCountry: 'MK',
    vehicleRegistrationCountry: 'MK',
    insurerCountry: 'MK',
    scenario, participantRole, requestedRuleFamily: ruleFamily,
    now: new Date('2026-12-04T12:00:00Z'),
    documentProcessingConsentRecorded: true,
    rules: [{
      country: 'MK', scenario, participantRole, ruleFamily,
      metadata: { country: 'MK', sourceReference: packVersion, owner: 'prototype', lastReviewed: '2026-12-04', confidence: 1 },
      requiresProfessionalReview: Boolean(risk),
      damageCategoryCodes: [risk === 'structural' ? 'structural_damage_reported' : risk === 'totalLoss' ? 'total_loss_suspected' : 'panel_damage_reported'],
      inspectionReadinessMarkers: [phase === 'prepare' ? 'inspection_reference_needed' : 'inspection_reference_present'],
      repairAssessmentRoutingMarkers: ['repair_assessment_review'],
      evidenceReferences: evidence.map(key => ({ kind: 'document_reference', referenceId: 'S04-' + key, sourceReference: packVersion })),
    }],
  });

  const context = { phase, evidence, readiness: readiness.kind };
  if (!readiness.ready) return { ...context, kind: 'review', reason: risk ?? 'unavailable' };
  const missing = expected[phase].filter(key => !evidence.includes(key));
  if (missing.length) return { ...context, kind: 'missing', missing };
  if (phase !== 'offer') return { ...context, kind: phase };

  const compared = compareDocuments(repair, item.incomparable ? { ...offer, basis: 'partial' } : offer);
  return compared ? { ...context, kind: 'comparison', compared } : { ...context, kind: 'incomparable' };
}
