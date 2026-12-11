import { evaluateProcedureGuideReadiness } from './procedure-guide.mjs';

export const pack = {
  version: 'SVC02-MK-PROVË · 0.1',
  source: 'SRS §22.1.12–14',
  effective: '2026-12-04',
  reviewed: '2026-12-04',
};
const now = new Date(pack.effective + 'T12:00:00Z');
const base = { country: 'MK', claim: 'vehicle', phase: 'prepare', proof: 'receipt', notice: 'known' };
export const fixtures = {
  pergatit: base,
  dorezuar: { ...base, phase: 'submitted' },
  paDeshmi: { ...base, phase: 'submitted', proof: 'missing' },
  ploteso: { ...base, phase: 'supplement' },
  paAfat: { ...base, phase: 'supplement', notice: 'unknown' },
  dyAfate: { ...base, phase: 'supplement', notice: 'conflict' },
  refuzuar: { ...base, phase: 'refused' },
  jashte: { ...base, country: 'KS' },
};

const phases = {
  prepare: {
    family: 'document_collection',
    codes: ['preserve_incident_documents', 'record_damage_evidence'],
    documents: ['report', 'photos', 'policy'],
    proof: 'proofBefore',
    escalation: 'helpBefore',
  },
  submitted: {
    family: 'insurer_contact',
    codes: ['prepare_member_next_steps'],
    documents: ['copy', 'receipt'],
    proof: 'proofAfter',
    escalation: 'helpAfter',
  },
  supplement: {
    family: 'document_collection',
    codes: ['collect_policy_documents', 'preserve_incident_documents'],
    documents: ['notice', 'registration', 'estimate'],
    proof: 'proofSupplement',
    escalation: 'helpSupplement',
  },
  refused: { family: 'insurer_contact' },
};

const sampleDeadline = {
  kind: 'document_reference',
  referenceId: 'PROVË-NJOFTIM-12',
  summaryKey: 'sample-notice-answer',
  sourceReference: 'synthetic/notice-12',
  lastReviewed: pack.reviewed,
  confidence: 1,
};
const sampleDate = '2026-12-12';

export const publicPack = {
  version: 'SVC02-MK-PUBLIKE-PROVË · 0.1',
  source: 'SRS §10.4 · IDA-SVC-012/013 (sintetik)',
  jurisdiction: 'MK',
  zone: 'public_synthetic',
  effective: '2026-12-04',
  reviewed: '2026-12-04',
};

const publicSteps = {
  prepare: { documents: ['report', 'photos', 'policy'], proof: 'proofBefore' },
  submitted: { documents: ['copy', 'receipt'], proof: 'proofAfter' },
  supplement: { documents: ['notice', 'registration', 'estimate'], proof: 'proofSupplement' },
};

export function getPublicExample(input) {
  const step = publicSteps[input.phase];
  if (input.country !== publicPack.jurisdiction || input.claim !== 'vehicle' || !step) return null;
  const notice = { known: { date: sampleDate, channel: 'syntheticPortal' },
    dateOnly: { date: sampleDate }, channelOnly: { channel: 'syntheticPortal' } };
  const verified = input.phase === 'supplement' ? notice[input.notice] : null;
  return { ...step, date: verified?.date, channel: verified?.channel, source: publicPack };
}

export function getOutcome(input) {
  const phase = phases[input.phase];
  if (input.claim !== 'vehicle' || !phase) return { kind: 'outside', reason: 'claimOutside' };

  const scenario = input.phase === 'refused' ? 'coverage_dispute' : 'traffic_collision';
  const readiness = evaluateProcedureGuideReadiness({
    zone: 'member',
    jurisdiction: input.country,
    scenario,
    participantRole: 'member_driver',
    requestedRuleFamily: phase.family,
    now,
    rules: [{
      country: 'MK',
      jurisdictionRole: 'incident_country',
      scenario,
      participantRole: 'member_driver',
      ruleFamily: phase.family,
      metadata: { country: 'MK', sourceReference: pack.version, owner: 'prototype', lastReviewed: pack.reviewed, confidence: 1 },
      conclusion: input.phase === 'refused' ? 'professional_review_required' : 'procedure_guide_supported',
      procedureCodes: phase.codes,
      deadlineRequired: input.phase === 'supplement',
      deadlineReferences: input.phase === 'supplement' && input.notice !== 'unknown' ? [{
        ...sampleDeadline,
        conflictsWith: input.notice === 'conflict' ? ['synthetic/notice-13'] : [],
      }] : [],
    }],
  });

  if (!readiness.ready) {
    const reasons = {
      missing_rule: 'countryOutside',
      professional_review_required: 'refusalReview',
      deadline_conflicting: 'deadlineConflict',
      deadline_missing: 'deadlineMissing',
    };
    return {
      kind: readiness.kind === 'missing_rule' ? 'outside' : 'review',
      reason: reasons[readiness.kind] ?? 'packUnavailable',
      readiness: readiness.kind,
    };
  }
  const needsProof = input.phase === 'submitted' && input.proof !== 'receipt';
  return {
    kind: needsProof ? 'missing' : 'guide',
    phase: input.phase,
    ...phase,
    readiness: readiness.kind,
    deadline: readiness.deadlineReferences.length ? sampleDate : null,
  };
}
