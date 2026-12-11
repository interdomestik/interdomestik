// Generated from Interdomestik b254e333acff0e85d6b3f58ab4ad8c8760a032e1.

// ../../../../../../../../../private/tmp/interdomestik-svc03-src.4UEmJuzr/packages/domain-assistance/src/types.ts
var MINIMUM_COUNTRY_RULE_CONFIDENCE = 0.8;

// ../../../../../../../../../private/tmp/interdomestik-svc03-src.4UEmJuzr/packages/domain-assistance/src/rules/disclaimers.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc03-src.4UEmJuzr/packages/domain-assistance/src/rules/country-rules.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc03-src.4UEmJuzr/packages/domain-assistance/src/rules/rule-utils.ts
function minimumCountryRuleConfidence(value) {
  if (!isFiniteConfidence(value) || value < 0 || value > 1) {
    return MINIMUM_COUNTRY_RULE_CONFIDENCE;
  }
  return value < MINIMUM_COUNTRY_RULE_CONFIDENCE ? MINIMUM_COUNTRY_RULE_CONFIDENCE : value;
}
function normalizeStaleAfterDays(value) {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : void 0;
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

// ../../../../../../../../../private/tmp/interdomestik-svc03-src.4UEmJuzr/packages/domain-assistance/src/rules/injury-category.ts
var INJURY_CATEGORY_RULE_FAMILIES = ["injury_category_precheck"];
var INJURY_CATEGORY_SCENARIOS = [
  "traffic_collision",
  "cross_border_collision",
  "pedestrian_or_cyclist_collision"
];
var INJURY_CATEGORY_PARTICIPANT_ROLES = [
  "member_driver",
  "member_passenger",
  "member_pedestrian",
  "member_cyclist"
];
var INJURY_CATEGORY_CODES = [
  "soft_tissue_reported",
  "fracture_or_dislocation_reported",
  "head_neck_or_spine_reported",
  "psychological_distress_reported",
  "medical_attention_unknown",
  "urgent_medical_review_indicator"
];
var INJURY_CATEGORY_SEVERITY_BANDS = [
  "minor_reported",
  "moderate_reported",
  "serious_reported",
  "urgent_review_required"
];
var INJURY_PRIVACY_ALIGNMENT = {
  processingPurpose: "injury_category_precheck",
  documentSensitivity: "sensitive_health",
  medicalDocumentConsentType: "medical_document_processing",
  aiExtractionConsentType: "ai_document_extraction",
  article9Basis: "explicit_consent",
  retentionPolicyKey: "member_assistance_sensitive_health_v1"
};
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
function evaluateInjuryCategoryPrecheck(input) {
  const minimumConfidence = minimumInjuryConfidence(input.minimumConfidence);
  const applicableJurisdictionCountry = normalizeCountry(input.applicableJurisdictionCountry);
  const incidentCountry = normalizeCountry(input.incidentCountry) || applicableJurisdictionCountry;
  const metadata = completeMetadataFromRules(input.rules);
  const base = injuryReadinessContext(input, {
    minimumConfidence,
    applicableJurisdictionCountry,
    incidentCountry,
    countryRuleMetadata: metadata
  });
  const closed = (kind, outcomeKind, countryRuleMetadata = base.countryRuleMetadata) => {
    return injuryReadiness({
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
  if (applicableJurisdictionCountry.length === 0) {
    return closed("missing_jurisdiction", "manual_review_required");
  }
  if (incidentCountry.length > 0 && incidentCountry !== applicableJurisdictionCountry && !isFilled(input.jurisdictionTieBreakerReason)) {
    return closed("jurisdiction_tie_breaker_missing", "manual_review_required");
  }
  if (!isInjuryCategoryRuleFamily(input.requestedRuleFamily)) {
    return closed("unsupported_rule_family", "uncertain");
  }
  if (!isInjuryCategoryScenario(input.scenario)) {
    return closed("unsupported_scenario", "uncertain");
  }
  if (!isInjuryCategoryParticipantRole(input.participantRole)) {
    return closed("unsupported_role", "uncertain");
  }
  if (isOutOfScopeMedicalAssessment(input)) {
    return closed("out_of_scope", "out_of_scope");
  }
  if (input.sensitiveHealthEvidence === true && input.medicalDocumentConsentRecorded !== true) {
    return closed("privacy_consent_missing", "manual_review_required");
  }
  if (input.sensitiveHealthEvidence === true && input.article9ExplicitConsentRecorded !== true) {
    return closed("article_9_consent_missing", "manual_review_required");
  }
  const applicableRules = input.rules.filter(
    (rule) => isApplicableRule(rule, input, applicableJurisdictionCountry)
  );
  const relevantRules = input.rules.filter((rule) => isRelevantInjuryRule(rule, input));
  if (applicableRules.length === 0) {
    return closed("missing_rule", "manual_review_required");
  }
  if (applicableRules.some((rule) => !isCompleteCountryRuleMetadata(rule.metadata))) {
    return closed("metadata_incomplete", "manual_review_required");
  }
  const applicableMetadata = applicableRules.map((rule) => rule.metadata);
  const conflictingSourceReferences = injuryConflictingSourceReferences({
    explicitReferences: input.conflictingSourceReferences,
    relevantRules,
    applicableRules,
    applicableJurisdictionCountry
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
  if (applicableRules.some(isOutOfScopeMedicalAssessment)) {
    return closed("out_of_scope", "out_of_scope", applicableMetadata);
  }
  if (applicableRules.some((rule) => rule.requiresProfessionalReview === true)) {
    return closed("professional_review_required", "manual_review_required", applicableMetadata);
  }
  const countryRuleReadiness2 = evaluateCountryRuleReadiness({
    conflictingSourceReferences,
    scenarioSupported: applicableRules.every((rule) => rule.scenarioSupported !== false),
    supportedCountry: applicableRules.every((rule) => rule.supportedCountry !== false),
    minimumConfidence,
    staleAfterDays: normalizeStaleAfterDays(input.staleAfterDays),
    now: input.now,
    metadata: applicableMetadata
  });
  if (countryRuleReadiness2.kind !== "ready") {
    return {
      ...base,
      kind: injuryKindFromCountryRule(countryRuleReadiness2.kind),
      ready: false,
      outcomeKind: countryRuleReadiness2.outcomeKind,
      humanReviewRequired: true,
      reasons: countryRuleReadiness2.reasons,
      minimumConfidence: countryRuleReadiness2.minimumConfidence,
      countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
      categoryCodes: [],
      evidenceReferences: [],
      requiredDisclaimers: getRequiredDisclaimerCodes("member"),
      privacyAlignment: INJURY_PRIVACY_ALIGNMENT
    };
  }
  const categoryCodes = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.categoryCodes ?? [])
  );
  if (categoryCodes.length === 0 || categoryCodes.some((code) => !isInjuryCategoryCode(code))) {
    return closed(
      "unsupported_injury_category",
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  const severityBands = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.severityBand == null ? [] : [rule.severityBand])
  );
  if (severityBands.length !== 1 || severityBands.some((severityBand) => !isInjuryCategorySeverityBand(severityBand))) {
    return closed(
      "unsupported_severity_band",
      "manual_review_required",
      countryRuleReadiness2.countryRuleMetadata
    );
  }
  const evidenceReferences = uniqueEvidenceReferences(
    applicableRules.flatMap((rule) => rule.evidenceReferences ?? [])
  );
  return {
    ...base,
    kind: "ready",
    ready: true,
    outcomeKind: "eligible",
    humanReviewRequired: false,
    reasons: [
      {
        code: "injury_category_precheck_supported",
        messageKey: "assistance.injuryCategory.supported"
      }
    ],
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    categoryCodes,
    severityBand: severityBands[0],
    evidenceReferences,
    requiredDisclaimers: getRequiredDisclaimerCodes("member"),
    privacyAlignment: INJURY_PRIVACY_ALIGNMENT
  };
}
function injuryReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: `injury_category_${params.kind}`,
        messageKey: `assistance.injuryCategory.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.countryRuleMetadata,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    jurisdictionTieBreakerReason: params.jurisdictionTieBreakerReason,
    scenario: params.scenario,
    participantRole: params.participantRole,
    requestedRuleFamily: params.requestedRuleFamily,
    categoryCodes: [],
    evidenceReferences: [],
    requiredDisclaimers: getRequiredDisclaimerCodes("member"),
    privacyAlignment: INJURY_PRIVACY_ALIGNMENT
  };
}
function injuryReadinessContext(input, params) {
  return {
    requestedRuleFamily: input.requestedRuleFamily,
    participantRole: input.participantRole,
    scenario: input.scenario,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    jurisdictionTieBreakerReason: input.jurisdictionTieBreakerReason,
    countryRuleMetadata: params.countryRuleMetadata,
    minimumConfidence: params.minimumConfidence
  };
}
function injuryConflictingSourceReferences(params) {
  const sourceReferences = [
    ...params.explicitReferences ?? [],
    ...findContradictingSourceReferences(params.relevantRules)
  ];
  const hasCountryMismatch = params.applicableRules.some((rule) => {
    return normalizeCountry(rule.metadata?.country) !== params.applicableJurisdictionCountry;
  });
  if (hasCountryMismatch) {
    sourceReferences.push("injury-category/metadata-country-mismatch");
  }
  return sourceReferences;
}
function isRelevantInjuryRule(rule, input) {
  return rule.scenario === input.scenario && rule.participantRole === input.participantRole && rule.ruleFamily === input.requestedRuleFamily;
}
function isApplicableRule(rule, input, applicableJurisdictionCountry) {
  return [
    normalizeCountry(rule.country) === applicableJurisdictionCountry,
    rule.scenario === input.scenario,
    rule.participantRole === input.participantRole,
    rule.ruleFamily === input.requestedRuleFamily
  ].every(Boolean);
}
function uniqueEvidenceReferences(references) {
  const seen = /* @__PURE__ */ new Set();
  const output = [];
  for (const reference of references) {
    if (!isCompleteEvidenceReference(reference)) {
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
function injuryKindFromCountryRule(kind) {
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
    const subject = `${rule.scenario}:${rule.participantRole}:${rule.ruleFamily}`;
    const nextGroup = groupedRules.get(subject) ?? [];
    nextGroup.push(rule);
    groupedRules.set(subject, nextGroup);
  }
  return [...groupedRules.values()].flatMap((group) => {
    const categorySets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.categoryCodes ?? []).join("|"))
    );
    const severityBands = new Set(group.map((rule) => rule.severityBand ?? ""));
    if (categorySets.size <= 1 && severityBands.size <= 1) {
      return [];
    }
    return group.flatMap((rule) => {
      return isCompleteCountryRuleMetadata(rule.metadata) ? [rule.metadata.sourceReference] : [];
    });
  });
}
function isOutOfScopeMedicalAssessment(input) {
  return [
    input.requiresMedicalAssessment,
    input.requiresDiagnosis,
    input.requiresPrognosis,
    input.requiresTreatmentAdvice,
    input.requiresInvalidityCoefficient,
    input.requiresCompensationValuation,
    input.requiresInsurerLiabilityAssessment
  ].some(Boolean);
}
function isCompleteCountryRuleMetadata(metadata) {
  if (metadata == null || !COUNTRY_METADATA_TEXT_FIELDS.every((field) => isFilled(metadata[field]))) {
    return false;
  }
  return isFiniteConfidence(metadata.confidence);
}
function isCompleteEvidenceReference(reference) {
  return reference != null && isAssistanceEvidenceKind(reference.kind) && isFilled(reference.referenceId) && isFilled(reference.sourceReference) && isFilled(reference.lastReviewed) && isFiniteConfidence(reference.confidence);
}
function isAssistanceEvidenceKind(value) {
  return typeof value === "string" && ASSISTANCE_EVIDENCE_KINDS.includes(value);
}
function isInjuryCategoryRuleFamily(value) {
  return INJURY_CATEGORY_RULE_FAMILIES.includes(value);
}
function isInjuryCategoryScenario(value) {
  return INJURY_CATEGORY_SCENARIOS.includes(value);
}
function isInjuryCategoryParticipantRole(value) {
  return INJURY_CATEGORY_PARTICIPANT_ROLES.includes(value);
}
function isInjuryCategoryCode(value) {
  return INJURY_CATEGORY_CODES.includes(value);
}
function isInjuryCategorySeverityBand(value) {
  return INJURY_CATEGORY_SEVERITY_BANDS.includes(value);
}
function minimumInjuryConfidence(value) {
  return minimumCountryRuleConfidence(value);
}
export {
  evaluateInjuryCategoryPrecheck
};
