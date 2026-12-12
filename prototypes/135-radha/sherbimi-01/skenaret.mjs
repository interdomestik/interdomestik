import { evaluateLegalBasisPrecheck } from './legal-basis.mjs';

export const packVersion = 'SVC01-PROVË · 0.1';
export const documentKeys = ['report', 'photos', 'registration', 'policy'];
const standard = {
  country: 'MK', injury: 'no', incidentDate: '28.11.2026', connection: 'yes',
  responsibility: 'known', coverage: 'known', docs: documentKeys,
};
export const fixtures = {
  plote: standard,
  mungon: { ...standard, docs: ['photos', 'policy'] },
  mospajtim: { ...standard, responsibility: 'disputed' },
  dobet: { ...standard, connection: 'no' },
  jashte: { ...standard, country: 'ZZ' },
};
export const blank = {
  country: '', injury: '', incidentDate: '', connection: '', responsibility: '', coverage: '', docs: [],
};

export function parseIncidentDate(value) {
  const parts = /^(\d{2})\.(\d{2})\.(\d{4})$|^(\d{2})(\d{2})(\d{4})$/.exec(value.trim());
  if (!parts) return '';
  const [,dottedDay,dottedMonth,dottedYear,day,month,year] = parts;
  const date = [dottedYear ?? year, dottedMonth ?? month, dottedDay ?? day].join('-');
  const time = new Date(date + 'T12:00:00Z');
  return !date.startsWith('0000') && Number.isFinite(time.getTime()) && time.toISOString().slice(0,10) === date ? date : '';
}

export function scopeIssue(input) {
  if (input.injury === 'yes') return 'injury';
  if (input.country !== 'MK') return 'country';
  if (input.injury === 'unknown') return 'unknownInjury';
  return null;
}

export function outcome(input) {
  const scope = scopeIssue(input);
  if (scope) return { kind: scope === 'unknownInjury' ? 'review' : 'outside', reasons: [scope], missing: [] };

  const disputed = input.responsibility === 'disputed';
  const rule = evaluateLegalBasisPrecheck({
    zone: 'member',
    jurisdiction: input.country,
    scenario: 'traffic_collision',
    participantRole: 'member_driver',
    requestedRuleFamily: 'traffic_liability_basis',
    now: new Date('2026-12-04T12:00:00+01:00'),
    conflictingSourceReferences: disputed ? ['prototype/contradictory-record'] : [],
    rules: [{
      jurisdictionRole: 'incident_country',
      country: 'MK',
      scenario: 'traffic_collision',
      participantRole: 'member_driver',
      ruleFamily: 'traffic_liability_basis',
      conclusion: 'legal_basis_precheck_supported',
      metadata: { country: 'MK', sourceReference: packVersion, owner: 'prototype', lastReviewed: '2026-12-04', confidence: 1 },
    }],
  });

  if (!rule.ready) return { kind: 'review', reasons: [disputed ? 'disputed' : 'ruleUnavailable'], missing: [] };

  const missing = documentKeys.filter(key => !input.docs.includes(key));
  const dateKnown = Boolean(parseIncidentDate(input.incidentDate));
  if (missing.length || !dateKnown) {
    return { kind: 'missing', reasons: dateKnown ? [] : ['dateMissing'], missing };
  }
  if (input.connection === 'no') return { kind: 'weak', reasons: ['linkUnclear'], missing: [] };

  const reasons = [];
  if (input.connection === 'unknown') reasons.push('linkUnclear');
  if (input.responsibility === 'unknown') reasons.push('responsibilityUnknown');
  if (input.coverage === 'unknown') reasons.push('coverageUnknown');
  return reasons.length ? { kind: 'review', reasons, missing: [] } : { kind: 'ready', reasons: [], missing: [] };
}
