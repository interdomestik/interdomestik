// Generated from Interdomestik b254e333acff0e85d6b3f58ab4ad8c8760a032e1.

// ../../../../../../../../../private/tmp/interdomestik-svc02-src.wYbzYgDV/packages/domain-assistance/src/types.ts
var MINIMUM_COUNTRY_RULE_CONFIDENCE = 0.8;

// ../../../../../../../../../private/tmp/interdomestik-svc02-src.wYbzYgDV/packages/domain-assistance/src/rules/disclaimers.ts
var FREE_ZONE_DISCLAIMERS = [
  "not_legal_advice",
  "not_medical_advice",
  "not_insurer_assessment",
  "not_professional_opinion",
  "educational_only"
];
var MEMBER_ZONE_DISCLAIMERS = [
  "not_legal_advice",
  "not_medical_advice",
  "not_insurer_assessment",
  "not_professional_opinion",
  "educational_only",
  "professional_review_required"
];
var PROFESSIONAL_RECOVERY_DISCLAIMERS = [
  "professional_review_required"
];
function getRequiredDisclaimerCodes(zone) {
  if (zone === "free") {
    return FREE_ZONE_DISCLAIMERS;
  }
  if (zone === "member") {
    return MEMBER_ZONE_DISCLAIMERS;
  }
  return PROFESSIONAL_RECOVERY_DISCLAIMERS;
}

// ../../../../../../../../../private/tmp/interdomestik-svc02-src.wYbzYgDV/packages/domain-assistance/src/rules/country-rules.ts
function evaluateCountryRuleReadiness(input) {
  const minimumConfidence = isConfidenceValue(input.minimumConfidence) ? input.minimumConfidence : MINIMUM_COUNTRY_RULE_CONFIDENCE;
  const metadata = normalizeMetadata(input.metadata);
  if (input.supportedCountry === false) {
    return countryRuleReadiness({
      kind: "unsupported_country",
      outcomeKind: "unsupported_country",
      metadata,
      minimumConfidence
    });
  }
  if (metadata.length === 0) {
    return countryRuleReadiness({
      kind: "missing",
      outcomeKind: "manual_review_required",
      metadata,
      minimumConfidence
    });
  }
  if (input.scenarioSupported === false) {
    return countryRuleReadiness({
      kind: "unsupported_scenario",
      outcomeKind: "uncertain",
      metadata,
      minimumConfidence
    });
  }
  if (metadata.some((rule) => isCountryRuleStale(rule, input.now, input.staleAfterDays))) {
    return countryRuleReadiness({
      kind: "stale",
      outcomeKind: "manual_review_required",
      metadata,
      minimumConfidence
    });
  }
  if ((input.conflictingSourceReferences ?? []).length > 0) {
    return countryRuleReadiness({
      kind: "conflicting",
      outcomeKind: "manual_review_required",
      metadata,
      minimumConfidence
    });
  }
  if (metadata.some(
    (rule) => !isConfidenceValue(rule.confidence) || rule.confidence < minimumConfidence
  )) {
    return countryRuleReadiness({
      kind: "low_confidence",
      outcomeKind: "uncertain",
      metadata,
      minimumConfidence
    });
  }
  return {
    kind: "ready",
    ready: true,
    outcomeKind: "eligible",
    humanReviewRequired: false,
    reasons: [],
    minimumConfidence,
    countryRuleMetadata: metadata
  };
}
function isConfidenceValue(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}
function countryRuleReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: `country_rule_${params.kind}`,
        messageKey: `assistance.countryRule.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.metadata
  };
}
function normalizeMetadata(metadata) {
  if (metadata == null) {
    return [];
  }
  if (Array.isArray(metadata)) {
    return metadata;
  }
  return [metadata];
}
function isCountryRuleStale(metadata, now, staleAfterDays = 180) {
  const reviewedAt = new Date(metadata.lastReviewed);
  if (Number.isNaN(reviewedAt.getTime())) {
    return true;
  }
  const staleAfterMs = staleAfterDays * 24 * 60 * 60 * 1e3;
  return now.getTime() - reviewedAt.getTime() > staleAfterMs;
}

// ../../../../../../../../../private/tmp/interdomestik-svc02-src.wYbzYgDV/packages/domain-assistance/src/rules/rule-utils.ts
function minimumCountryRuleConfidence(value) {
  if (!isFiniteConfidence(value) || value < 0 || value > 1) {
    return MINIMUM_COUNTRY_RULE_CONFIDENCE;
  }
  return value < MINIMUM_COUNTRY_RULE_CONFIDENCE ? MINIMUM_COUNTRY_RULE_CONFIDENCE : value;
}
function uniqueNonEmptyStrings(values) {
  const output = [];
  for (const value of values) {
    const normalized = value.trim();
    if (normalized.length > 0 && !output.includes(normalized)) {
      output.push(normalized);
    }
  }
  return output;
}
function isFilled(value) {
  return typeof value === "string" && value.trim() !== "";
}
function isFiniteConfidence(value) {
  return typeof value === "number" && Number.isFinite(value);
}
function normalizeCountry(country) {
  return typeof country === "string" ? country.trim().toLocaleUpperCase("en-US") : "";
}

// ../../../../../../../../../private/tmp/interdomestik-svc02-src.wYbzYgDV/packages/domain-assistance/src/rules/procedure-guide.ts
var PROCEDURE_GUIDE_RULE_FAMILIES = [
  "post_incident_notice",
  "insurer_contact",
  "document_collection",
  "cross_border_next_steps"
];
var PROCEDURE_GUIDE_SCENARIOS = [
  "traffic_collision",
  "cross_border_collision",
  "coverage_dispute"
];
var PROCEDURE_GUIDE_PARTICIPANT_ROLES = [
  "member_driver",
  "member_passenger",
  "member_owner",
  "counterparty_driver"
];
var PROCEDURE_GUIDE_CODES = [
  "notice_counterparty_insurer",
  "preserve_incident_documents",
  "contact_member_insurer",
  "collect_policy_documents",
  "confirm_green_card_documents",
  "record_damage_evidence",
  "request_professional_review",
  "prepare_member_next_steps"
];
var ASSISTANCE_EVIDENCE_KINDS = [
  "checklist_item",
  "country_rule",
  "member_statement_summary",
  "document_reference",
  "professional_review_reference",
  "agreement_reference",
  "consent_reference",
  "finance_audit_reference"
];
var COUNTRY_METADATA_TEXT_FIELDS = [
  "country",
  "sourceReference",
  "owner",
  "lastReviewed"
];
function evaluateProcedureGuideReadiness(input) {
  const minimumConfidence = minimumProcedureConfidence(input.minimumConfidence);
  const jurisdiction = normalizeCountry(input.jurisdiction);
  const metadata = completeMetadataFromRules(input.rules);
  const base = procedureReadinessContext(input, jurisdiction, minimumConfidence, metadata);
  const closed = (kind, outcomeKind, countryRuleMetadata = base.countryRuleMetadata) => {
    return procedureReadiness({
      ...base,
      countryRuleMetadata,
      kind,
      outcomeKind
    });
  };
  if (input.zone === "professional_recovery" || input.requiresProfessionalRecovery === true) {
    return closed("requires_professional_recovery", "requires_professional_recovery");
  }
  if (input.zone !== "member") {
    return closed("requires_member_zone", "requires_member_zone");
  }
  if (jurisdiction.length === 0) {
    return closed("missing_jurisdiction", "manual_review_required");
  }
  if (!isProcedureGuideRuleFamily(input.requestedRuleFamily)) {
    return closed("unsupported_rule_family", "uncertain");
  }
  if (!isProcedureGuideScenario(input.scenario)) {
    return closed("unsupported_scenario", "uncertain");
  }
  if (!isProcedureGuideParticipantRole(input.participantRole)) {
    return closed("unsupported_role", "uncertain");
  }
  const applicableRules = input.rules.filter((rule) => isApplicableRule(rule, input, jurisdiction));
  const relevantRules = input.rules.filter((rule) => isRelevantProcedureRule(rule, input));
  if (applicableRules.length === 0) {
    return closed("missing_rule", "manual_review_required");
  }
  if (applicableRules.some((rule) => !isCompleteCountryRuleMetadata(rule.metadata))) {
    return closed("metadata_incomplete", "manual_review_required");
  }
  const applicableMetadata = collectApplicableRuleMetadata(applicableRules);
  const conflictingSourceReferences = procedureConflictingSourceReferences({
    explicitReferences: input.conflictingSourceReferences,
    relevantRules,
    applicableRules,
    jurisdiction
  });
  if (applicableRules.some((rule) => rule.requiresProfessionalRecovery === true)) {
    return closed(
      "requires_professional_recovery",
      "requires_professional_recovery",
      applicableMetadata
    );
  }
  if (applicableRules.some((rule) => rule.ruleFamilySupported === false)) {
    return closed("unsupported_rule_family", "uncertain", applicableMetadata);
  }
  if (applicableRules.some((rule) => rule.roleSupported === false)) {
    return closed("unsupported_role", "uncertain", applicableMetadata);
  }
  if (input.requiresLegalInterpretation === true || applicableRules.some((rule) => rule.requiresLegalInterpretation === true)) {
    return closed("out_of_scope", "out_of_scope", applicableMetadata);
  }
  if (applicableRules.some(
    (rule) => rule.requiresProfessionalReview === true || rule.conclusion === "professional_review_required"
  )) {
    return closed("professional_review_required", "manual_review_required", applicableMetadata);
  }
  const countryRuleReadiness2 = evaluateProcedureCountryReadiness(input, {
    metadata: applicableMetadata,
    minimumConfidence,
    rules: applicableRules,
    conflictingSourceReferences
  });
  if (countryRuleReadiness2.kind !== "ready") {
    return {
      ...base,
      kind: procedureKindFromCountryRule(countryRuleReadiness2.kind),
      ready: false,
      outcomeKind: countryRuleReadiness2.outcomeKind,
      humanReviewRequired: true,
      reasons: countryRuleReadiness2.reasons,
      minimumConfidence: countryRuleReadiness2.minimumConfidence,
      countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
      procedureCodes: [],
      deadlineReferences: [],
      requiredDisclaimers: getRequiredDisclaimerCodes("member")
    };
  }
  if (applicableRules.some((rule) => rule.conclusion !== "procedure_guide_supported")) {
    return closed(
      "unsupported_procedure",
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  if (applicableRules.some((rule) => uniqueNonEmptyStrings(rule.procedureCodes ?? []).length === 0)) {
    return closed(
      "unsupported_procedure",
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  const procedureCodes = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.procedureCodes ?? [])
  );
  if (procedureCodes.some((code) => !isProcedureGuideCode(code))) {
    return closed(
      "unsupported_procedure_code",
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  const deadlineReadiness = evaluateDeadlineReferences(input, applicableRules);
  if (deadlineReadiness.kind !== "ready") {
    return closed(
      deadlineReadiness.kind,
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  return {
    ...base,
    kind: "ready",
    ready: true,
    outcomeKind: "eligible",
    humanReviewRequired: false,
    reasons: [
      {
        code: "procedure_guide_supported",
        messageKey: "assistance.procedureGuide.supported"
      }
    ],
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    procedureCodes,
    deadlineReferences: deadlineReadiness.deadlineReferences,
    requiredDisclaimers: getRequiredDisclaimerCodes("member")
  };
}
function procedureReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: `procedure_guide_${params.kind}`,
        messageKey: `assistance.procedureGuide.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.countryRuleMetadata,
    jurisdiction: params.jurisdiction,
    scenario: params.scenario,
    participantRole: params.participantRole,
    requestedRuleFamily: params.requestedRuleFamily,
    legalBasisReference: params.legalBasisReference,
    procedureCodes: [],
    deadlineReferences: [],
    requiredDisclaimers: getRequiredDisclaimerCodes("member")
  };
}
function procedureReadinessContext(input, jurisdiction, minimumConfidence, countryRuleMetadata) {
  return {
    requestedRuleFamily: input.requestedRuleFamily,
    participantRole: input.participantRole,
    scenario: input.scenario,
    legalBasisReference: input.legalBasisReference,
    jurisdiction,
    countryRuleMetadata,
    minimumConfidence
  };
}
function collectApplicableRuleMetadata(rules) {
  const metadata = [];
  for (const rule of rules) {
    metadata.push(rule.metadata);
  }
  return metadata;
}
function procedureConflictingSourceReferences(params) {
  const sourceReferences = [
    ...params.explicitReferences ?? [],
    ...findContradictingSourceReferences(params.relevantRules)
  ];
  const hasCountryMismatch = params.applicableRules.some((rule) => {
    return normalizeCountry(rule.metadata?.country) !== params.jurisdiction;
  });
  if (hasCountryMismatch) {
    sourceReferences.push("procedure-guide/metadata-country-mismatch");
  }
  return sourceReferences;
}
function evaluateProcedureCountryReadiness(input, params) {
  const supportedCountry = params.rules.every((rule) => rule.supportedCountry !== false);
  const scenarioSupported = params.rules.every((rule) => rule.scenarioSupported !== false);
  return evaluateCountryRuleReadiness({
    conflictingSourceReferences: params.conflictingSourceReferences,
    scenarioSupported,
    supportedCountry,
    minimumConfidence: params.minimumConfidence,
    staleAfterDays: normalizeStaleAfterDays(input.staleAfterDays),
    now: input.now,
    metadata: params.metadata
  });
}
function isRelevantProcedureRule(rule, input) {
  return rule.scenario === input.scenario && rule.participantRole === input.participantRole && rule.ruleFamily === input.requestedRuleFamily;
}
function isApplicableRule(rule, input, jurisdiction) {
  return [
    normalizeCountry(rule.country) === jurisdiction && rule.jurisdictionRole === "incident_country",
    rule.scenario === input.scenario,
    rule.participantRole === input.participantRole,
    rule.ruleFamily === input.requestedRuleFamily
  ].every(Boolean);
}
function evaluateDeadlineReferences(input, applicableRules) {
  const rulesRequiringDeadlines = applicableRules.filter((rule) => rule.deadlineRequired !== false);
  if (rulesRequiringDeadlines.some(
    (rule) => completeDeadlineReferences(rule.deadlineReferences).length === 0
  )) {
    return { kind: "deadline_missing" };
  }
  const references = applicableRules.flatMap((rule) => rule.deadlineReferences ?? []);
  if (references.some((reference) => !isCompleteDeadlineReference(reference))) {
    return { kind: "deadline_missing" };
  }
  if ((input.conflictingDeadlineReferences ?? []).length > 0 || references.some((reference) => (reference.conflictsWith ?? []).length > 0)) {
    return { kind: "deadline_conflicting" };
  }
  if (references.some((reference) => {
    return typeof reference.confidence === "number" && (!Number.isFinite(reference.confidence) || reference.confidence < inputMinimum(input) || reference.confidence > 1);
  })) {
    return { kind: "deadline_low_confidence" };
  }
  const staleAfterDays = normalizeStaleAfterDays(
    input.deadlineStaleAfterDays ?? input.staleAfterDays
  );
  if (references.some((reference) => {
    return reference.stale === true || isDeadlineReferenceStale(reference, input.now, staleAfterDays);
  })) {
    return { kind: "deadline_stale" };
  }
  if (references.some((reference) => reference.ambiguous === true)) {
    return { kind: "deadline_ambiguous" };
  }
  return {
    kind: "ready",
    deadlineReferences: uniqueEvidenceReferences(references)
  };
}
function completeDeadlineReferences(references) {
  return (references ?? []).filter(isCompleteDeadlineReference);
}
function uniqueEvidenceReferences(references) {
  const seen = /* @__PURE__ */ new Set();
  const output = [];
  for (const reference of references) {
    if (!isCompleteDeadlineReference(reference)) {
      continue;
    }
    const key = `${reference.kind}:${reference.referenceId}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    output.push({
      kind: reference.kind,
      referenceId: reference.referenceId,
      summaryKey: reference.summaryKey,
      sourceReference: reference.sourceReference,
      lastReviewed: reference.lastReviewed,
      confidence: reference.confidence
    });
  }
  return output;
}
function procedureKindFromCountryRule(kind) {
  if (kind === "missing") {
    return "missing_rule";
  }
  return kind;
}
function completeMetadataFromRules(rules) {
  const metadata = [];
  for (const rule of rules) {
    if (isCompleteCountryRuleMetadata(rule.metadata)) {
      metadata.push(rule.metadata);
    }
  }
  return metadata;
}
function findContradictingSourceReferences(rules) {
  const groupedRules = /* @__PURE__ */ new Map();
  for (const rule of rules) {
    if (rule.conclusion == null) {
      continue;
    }
    const subject = conclusionSubject(rule);
    const nextGroup = groupedRules.get(subject) ?? [];
    nextGroup.push(rule);
    groupedRules.set(subject, nextGroup);
  }
  return [...groupedRules.values()].flatMap((group) => {
    const uniqueConclusions = new Set(group.map((rule) => rule.conclusion));
    if (uniqueConclusions.size <= 1) {
      return [];
    }
    return group.flatMap((rule) => {
      return isCompleteCountryRuleMetadata(rule.metadata) ? [rule.metadata.sourceReference] : [];
    });
  });
}
function conclusionSubject(rule) {
  const explicitSubject = rule.conclusionSubject?.trim();
  if (explicitSubject != null && explicitSubject.length > 0) {
    return explicitSubject;
  }
  return `${rule.scenario}:${rule.participantRole}:${rule.ruleFamily}`;
}
function isCompleteCountryRuleMetadata(metadata) {
  if (metadata == null || !COUNTRY_METADATA_TEXT_FIELDS.every((field) => isFilled(metadata[field]))) {
    return false;
  }
  return isFiniteConfidence(metadata.confidence);
}
function isCompleteDeadlineReference(reference) {
  return reference != null && isAssistanceEvidenceKind(reference.kind) && isFilled(reference.referenceId) && isFilled(reference.sourceReference) && isFilled(reference.lastReviewed) && isFiniteConfidence(reference.confidence);
}
function isAssistanceEvidenceKind(value) {
  return typeof value === "string" && ASSISTANCE_EVIDENCE_KINDS.includes(value);
}
function isProcedureGuideRuleFamily(value) {
  return PROCEDURE_GUIDE_RULE_FAMILIES.includes(value);
}
function isProcedureGuideScenario(value) {
  return PROCEDURE_GUIDE_SCENARIOS.includes(value);
}
function isProcedureGuideParticipantRole(value) {
  return PROCEDURE_GUIDE_PARTICIPANT_ROLES.includes(value);
}
function isProcedureGuideCode(value) {
  return PROCEDURE_GUIDE_CODES.includes(value);
}
function minimumProcedureConfidence(value) {
  return minimumCountryRuleConfidence(value);
}
function normalizeStaleAfterDays(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : void 0;
}
function isDeadlineReferenceStale(reference, now, staleAfterDays = 180) {
  const reviewedAtMs = Date.parse(reference.lastReviewed ?? "");
  if (!Number.isFinite(reviewedAtMs)) {
    return true;
  }
  const staleAfterMs = staleAfterDays * 24 * 60 * 60 * 1e3;
  return now.getTime() - reviewedAtMs > staleAfterMs;
}
function inputMinimum(input) {
  return minimumProcedureConfidence(input.minimumConfidence);
}
export {
  evaluateProcedureGuideReadiness
};
