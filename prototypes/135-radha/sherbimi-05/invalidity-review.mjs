// Generated from Interdomestik 51f5f4e92c51c24de35ddf8b1d8e199c0cd2b798.

// ../../../../../../../../../private/tmp/interdomestik-svc05-src.xJVukfRf/packages/domain-assistance/src/types.ts
var MINIMUM_COUNTRY_RULE_CONFIDENCE = 0.8;

// ../../../../../../../../../private/tmp/interdomestik-svc05-src.xJVukfRf/packages/domain-assistance/src/rules/disclaimers.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc05-src.xJVukfRf/packages/domain-assistance/src/rules/country-rules.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc05-src.xJVukfRf/packages/domain-assistance/src/rules/rule-utils.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc05-src.xJVukfRf/packages/domain-assistance/src/rules/invalidity-review.ts
var INVALIDITY_REVIEW_RULE_FAMILIES = ["invalidity_review"];
var INVALIDITY_REVIEW_SCENARIOS = [
  "traffic_injury_invalidity",
  "cross_border_traffic_injury_invalidity",
  "green_card_vehicle_invalidity",
  "non_vehicle_injury_invalidity"
];
var INVALIDITY_REVIEW_PARTICIPANT_ROLES = [
  "member_driver",
  "member_passenger",
  "member_pedestrian",
  "member_cyclist",
  "member_claimant"
];
var INVALIDITY_REVIEW_REASON_CODES = [
  "injury_category_review_required",
  "functional_limitation_review_required",
  "treatment_course_review_required",
  "cross_border_invalidity_review_required",
  "vehicle_context_review_required",
  "expert_human_review_required"
];
var INVALIDITY_PREREQUISITE_STATUS_CODES = [
  "injury_category_reference_present",
  "vehicle_damage_reference_present",
  "medical_document_reference_present",
  "consent_reference_present",
  "jurisdiction_reference_present"
];
var INVALIDITY_REVIEW_PRIVACY_ALIGNMENT = {
  processingPurpose: "invalidity_review",
  aiExtractionProcessingPurpose: "ai_document_extraction",
  medicalDocumentConsentType: "medical_document_processing",
  aiExtractionConsentType: "ai_document_extraction",
  article9Basis: "explicit_consent",
  sensitiveHealthDocumentSensitivity: "sensitive_health",
  ordinaryDocumentSensitivity: "personal",
  legalDocumentSensitivity: "legal_professional_recovery",
  redactionPosture: "structured_references_only",
  aiPosture: "non_final_no_training_zero_retention_human_review",
  retentionPolicyKey: "member_assistance_invalidity_review_v1"
};
var INVALIDITY_REVIEW_REQUIRED_DISCLAIMERS = [
  ...getRequiredDisclaimerCodes("member")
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
function evaluateInvalidityReview(input) {
  const minimumConfidence = minimumInvalidityConfidence(input.minimumConfidence);
  const applicableJurisdictionCountry = normalizeCountry(input.applicableJurisdictionCountry);
  const incidentCountry = normalizeCountry(input.incidentCountry) || applicableJurisdictionCountry;
  const memberResidenceCountry = normalizeCountry(input.memberResidenceCountry);
  const treatmentCountry = normalizeCountry(input.treatmentCountry);
  const vehicleRegistrationCountry = normalizeCountry(input.vehicleRegistrationCountry);
  const insurerCountry = normalizeCountry(input.insurerCountry);
  const metadata = completeMetadataFromRules(input.rules);
  const base = invalidityReadinessContext(input, {
    minimumConfidence,
    applicableJurisdictionCountry,
    incidentCountry,
    memberResidenceCountry,
    treatmentCountry,
    vehicleRegistrationCountry,
    insurerCountry,
    countryRuleMetadata: metadata,
    documentSensitivityClass: inferDocumentSensitivityClass(input.rules)
  });
  const closed = (kind, outcomeKind, countryRuleMetadata = base.countryRuleMetadata) => {
    return invalidityReadiness({
      ...base,
      countryRuleMetadata,
      kind,
      outcomeKind
    });
  };
  const inputFailure = invalidityInputFailure(input, base, closed);
  if (inputFailure != null) {
    return inputFailure;
  }
  const prerequisiteFailure = invalidityPrerequisiteFailure(input, closed);
  if (prerequisiteFailure != null) {
    return prerequisiteFailure;
  }
  const applicableRules = input.rules.filter(
    (rule) => isApplicableRule(rule, input, applicableJurisdictionCountry)
  );
  const ruleSelectionFailure = invalidityRuleSelectionFailure(applicableRules, closed);
  if (ruleSelectionFailure != null) {
    return ruleSelectionFailure;
  }
  const applicableMetadata = applicableRules.map((rule) => rule.metadata);
  const conflictingSourceReferences = invalidityConflictingSourceReferences({
    explicitReferences: input.conflictingSourceReferences,
    applicableRules,
    applicableJurisdictionCountry
  });
  const applicableRuleFailure = invalidityApplicableRuleFailure(
    applicableRules,
    applicableMetadata,
    closed
  );
  if (applicableRuleFailure != null) {
    return applicableRuleFailure;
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
    return invalidityCountryRuleFailure(base, countryRuleReadiness2);
  }
  const reviewRequiredReasonCodes = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.reviewReasonCodes ?? [])
  );
  const prerequisiteStatusCodes = uniqueNonEmptyStrings([
    ...applicableRules.flatMap((rule) => rule.prerequisiteStatusCodes ?? []),
    ...input.prerequisiteReferences.map((reference) => reference.statusCode)
  ]);
  const outputFailure = invalidityOutputFailure(
    {
      reviewRequiredReasonCodes,
      prerequisiteStatusCodes,
      applicableRules,
      countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata
    },
    closed
  );
  if (outputFailure != null) {
    return outputFailure;
  }
  const evidenceReferences = uniqueEvidenceReferences(
    applicableRules.flatMap((rule) => rule.evidenceReferences ?? []),
    inferDocumentSensitivityClass(applicableRules)
  );
  return {
    ...base,
    kind: "ready",
    ready: true,
    outcomeKind: "manual_review_required",
    humanReviewRequired: true,
    reasons: [
      {
        code: "invalidity_review_human_review_required",
        messageKey: "assistance.invalidity.humanReviewRequired"
      }
    ],
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    reviewRequiredReasonCodes,
    prerequisiteStatusCodes,
    prerequisiteReferences: input.prerequisiteReferences,
    evidenceReferences,
    requiredDisclaimers: INVALIDITY_REVIEW_REQUIRED_DISCLAIMERS,
    privacyAlignment: INVALIDITY_REVIEW_PRIVACY_ALIGNMENT,
    piiClassification: "medical_sensitive"
  };
}
function invalidityInputFailure(input, base, closed) {
  if (input.zone === "professional_recovery" || input.requiresProfessionalRecovery === true) {
    return closed("requires_professional_recovery", "requires_professional_recovery");
  }
  if (input.zone !== "member") {
    return closed("requires_member_zone", "requires_member_zone");
  }
  if (base.applicableJurisdictionCountry.length === 0) {
    return closed("missing_jurisdiction", "manual_review_required");
  }
  if (jurisdictionTieBreakerRequired(base) && !isFilled(input.jurisdictionTieBreakerReason)) {
    return closed("jurisdiction_tie_breaker_missing", "manual_review_required");
  }
  if (!isInvalidityReviewRuleFamily(input.requestedRuleFamily)) {
    return closed("unsupported_rule_family", "uncertain");
  }
  if (!isInvalidityReviewScenario(input.scenario)) {
    return closed("unsupported_scenario", "uncertain");
  }
  if (!isInvalidityReviewParticipantRole(input.participantRole)) {
    return closed("unsupported_role", "uncertain");
  }
  if (input.prerequisiteMatrixMetadataComplete === false) {
    return closed("prerequisite_matrix_incomplete", "manual_review_required");
  }
  return invalidityConsentOrScopeFailure(input, closed);
}
function invalidityConsentOrScopeFailure(input, closed) {
  if (isOutOfScopeInvalidityAssessment(input)) {
    return closed("out_of_scope", "out_of_scope");
  }
  if (input.medicalDocumentConsentRecorded !== true) {
    return closed("medical_document_consent_missing", "manual_review_required");
  }
  if (input.article9ExplicitConsentRecorded !== true) {
    return closed("article_9_consent_missing", "manual_review_required");
  }
  if (invalidityDocumentProcessingConsentRequired(input) && input.documentProcessingConsentRecorded !== true) {
    return closed("document_processing_consent_missing", "manual_review_required");
  }
  if (input.aiExtractionRequested === true && input.aiExtractionConsentRecorded !== true) {
    return closed("ai_extraction_consent_missing", "manual_review_required");
  }
  if ((input.aiExtractionRequested === true || input.aiAssistedEvidenceUsed === true) && (input.aiNoTrainingConfirmed !== true || input.aiZeroRetentionConfirmed !== true || input.aiNonFinalConfirmed !== true || input.aiHumanReviewConfirmed !== true)) {
    return closed("ai_posture_incomplete", "manual_review_required");
  }
  return null;
}
function invalidityPrerequisiteFailure(input, closed) {
  if (input.prerequisiteReferences.some(
    (reference) => !isInvalidityPrerequisiteStatusCode(reference.statusCode)
  )) {
    return closed("unsupported_prerequisite_code", "manual_review_required");
  }
  if (input.prerequisiteReferences.some((reference) => !isCompletePrerequisiteReference(reference))) {
    return closed("prerequisite_matrix_incomplete", "manual_review_required");
  }
  if (!input.prerequisiteReferences.some((reference) => reference.packType === "injury_category")) {
    return closed("injury_prerequisite_missing", "manual_review_required");
  }
  if (invalidityVehicleContextRequired(input) && !input.prerequisiteReferences.some((reference) => reference.packType === "vehicle_damage")) {
    return closed("vehicle_prerequisite_missing", "manual_review_required");
  }
  return null;
}
function invalidityRuleSelectionFailure(applicableRules, closed) {
  if (applicableRules.length === 0) {
    return closed("missing_rule", "manual_review_required");
  }
  if (applicableRules.some((rule) => !isCompleteCountryRuleMetadata(rule.metadata))) {
    return closed("metadata_incomplete", "manual_review_required");
  }
  return null;
}
function invalidityApplicableRuleFailure(applicableRules, applicableMetadata, closed) {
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
  if (applicableRules.some(isOutOfScopeInvalidityAssessment)) {
    return closed("out_of_scope", "out_of_scope", applicableMetadata);
  }
  if (applicableRules.some((rule) => rule.requiresProfessionalReview === true)) {
    return closed("professional_review_required", "manual_review_required", applicableMetadata);
  }
  return null;
}
function invalidityCountryRuleFailure(base, countryRuleReadiness2) {
  return {
    ...base,
    kind: invalidityKindFromCountryRule(
      countryRuleReadiness2.kind
    ),
    ready: false,
    outcomeKind: countryRuleReadiness2.outcomeKind,
    humanReviewRequired: true,
    reasons: countryRuleReadiness2.reasons,
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    reviewRequiredReasonCodes: [],
    prerequisiteStatusCodes: [],
    prerequisiteReferences: [],
    evidenceReferences: [],
    requiredDisclaimers: INVALIDITY_REVIEW_REQUIRED_DISCLAIMERS,
    privacyAlignment: INVALIDITY_REVIEW_PRIVACY_ALIGNMENT,
    piiClassification: "medical_sensitive"
  };
}
function invalidityOutputFailure(params, closed) {
  if (params.reviewRequiredReasonCodes.length === 0 || params.reviewRequiredReasonCodes.some((code) => !isInvalidityReviewReasonCode(code))) {
    return closed(
      "unsupported_review_reason",
      "manual_review_required",
      params.countryRuleMetadata
    );
  }
  if (params.prerequisiteStatusCodes.length === 0 || params.prerequisiteStatusCodes.some((code) => !isInvalidityPrerequisiteStatusCode(code))) {
    return closed(
      "unsupported_prerequisite_code",
      "manual_review_required",
      params.countryRuleMetadata
    );
  }
  if (params.applicableRules.some((rule) => hasUnsupportedEvidenceType(rule))) {
    return closed(
      "unsupported_evidence_type",
      "manual_review_required",
      params.countryRuleMetadata
    );
  }
  return null;
}
function invalidityReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: `invalidity_review_${params.kind}`,
        messageKey: `assistance.invalidity.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.countryRuleMetadata,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    memberResidenceCountry: params.memberResidenceCountry,
    treatmentCountry: params.treatmentCountry,
    vehicleRegistrationCountry: params.vehicleRegistrationCountry,
    insurerCountry: params.insurerCountry,
    jurisdictionTieBreakerReason: params.jurisdictionTieBreakerReason,
    scenario: params.scenario,
    participantRole: params.participantRole,
    requestedRuleFamily: params.requestedRuleFamily,
    reviewRequiredReasonCodes: [],
    prerequisiteStatusCodes: [],
    prerequisiteReferences: [],
    evidenceReferences: [],
    requiredDisclaimers: INVALIDITY_REVIEW_REQUIRED_DISCLAIMERS,
    privacyAlignment: INVALIDITY_REVIEW_PRIVACY_ALIGNMENT,
    documentSensitivityClass: params.documentSensitivityClass,
    piiClassification: "medical_sensitive"
  };
}
function invalidityReadinessContext(input, params) {
  return {
    requestedRuleFamily: input.requestedRuleFamily,
    participantRole: input.participantRole,
    scenario: input.scenario,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    memberResidenceCountry: params.memberResidenceCountry,
    treatmentCountry: params.treatmentCountry,
    vehicleRegistrationCountry: params.vehicleRegistrationCountry,
    insurerCountry: params.insurerCountry,
    jurisdictionTieBreakerReason: input.jurisdictionTieBreakerReason,
    countryRuleMetadata: params.countryRuleMetadata,
    minimumConfidence: params.minimumConfidence,
    documentSensitivityClass: params.documentSensitivityClass
  };
}
function jurisdictionTieBreakerRequired(countries) {
  const comparedCountries = [
    countries.incidentCountry,
    countries.memberResidenceCountry,
    countries.treatmentCountry,
    countries.vehicleRegistrationCountry,
    countries.insurerCountry
  ].filter((country) => country.length > 0);
  return comparedCountries.some((country) => country !== countries.applicableJurisdictionCountry);
}
function invalidityVehicleContextRequired(input) {
  return [
    input.scenario === "traffic_injury_invalidity",
    input.scenario === "cross_border_traffic_injury_invalidity",
    input.scenario === "green_card_vehicle_invalidity",
    input.vehicleDamageEvidenceIncluded,
    input.vehicleRegistrationEvidenceIncluded,
    input.plateOrVinDerivedEvidenceIncluded,
    input.insurerVehicleCorrespondenceIncluded,
    input.repairEvidenceIncluded,
    input.towingEvidenceIncluded,
    input.bureauEvidenceIncluded,
    input.trafficIncidentEvidenceIncluded,
    isFilled(input.vehicleRegistrationCountry),
    isFilled(input.insurerCountry)
  ].some(Boolean);
}
function invalidityDocumentProcessingConsentRequired(input) {
  return input.documentEvidenceIncluded === true || invalidityVehicleContextRequired(input);
}
function invalidityConflictingSourceReferences(params) {
  const sourceReferences = [
    ...params.explicitReferences ?? [],
    ...findContradictingSourceReferences(params.applicableRules)
  ];
  const hasCountryMismatch = params.applicableRules.some((rule) => {
    return normalizeCountry(rule.metadata?.country) !== params.applicableJurisdictionCountry;
  });
  if (hasCountryMismatch) {
    sourceReferences.push("invalidity-review/metadata-country-mismatch");
  }
  return sourceReferences;
}
function isApplicableRule(rule, input, applicableJurisdictionCountry) {
  return [
    normalizeCountry(rule.country) === applicableJurisdictionCountry,
    rule.scenario === input.scenario,
    rule.participantRole === input.participantRole,
    rule.ruleFamily === input.requestedRuleFamily
  ].every(Boolean);
}
function uniqueEvidenceReferences(references, fallbackSensitivity) {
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
      confidence: reference.confidence,
      documentSensitivityClass: reference.documentSensitivityClass ?? fallbackSensitivity,
      processingPurpose: reference.processingPurpose ?? INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.processingPurpose
    });
  }
  return output;
}
function invalidityKindFromCountryRule(kind) {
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
    const reasonCodeSets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.reviewReasonCodes ?? []).join("|"))
    );
    const prerequisiteCodeSets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.prerequisiteStatusCodes ?? []).join("|"))
    );
    if (reasonCodeSets.size <= 1 && prerequisiteCodeSets.size <= 1) {
      return [];
    }
    return group.flatMap((rule) => {
      return isCompleteCountryRuleMetadata(rule.metadata) ? [rule.metadata.sourceReference] : [];
    });
  });
}
function isOutOfScopeInvalidityAssessment(input) {
  return [
    input.requiresMedicalDiagnosis,
    input.requiresPrognosis,
    input.requiresTreatmentAdvice,
    input.requiresInvalidityCoefficientCalculation,
    input.requiresCompensationValuation,
    input.requiresInsurerLiabilityAssessment,
    input.requiresInsurerCoverageDecision,
    input.requiresFraudDetermination,
    input.requiresSettlementStrategy,
    input.requiresLegalAdvice
  ].some(Boolean);
}
function hasUnsupportedEvidenceType(rule) {
  if (rule.evidenceKindsSupported == null) {
    return false;
  }
  return (rule.evidenceReferences ?? []).some(
    (reference) => !rule.evidenceKindsSupported?.includes(reference.kind)
  );
}
function inferDocumentSensitivityClass(rules) {
  if (rules.some(
    (rule) => rule.documentSensitivityClass === INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.legalDocumentSensitivity
  )) {
    return INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.legalDocumentSensitivity;
  }
  if (rules.some(
    (rule) => rule.documentSensitivityClass === INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.ordinaryDocumentSensitivity
  )) {
    return INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.ordinaryDocumentSensitivity;
  }
  return INVALIDITY_REVIEW_PRIVACY_ALIGNMENT.sensitiveHealthDocumentSensitivity;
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
function isCompletePrerequisiteReference(reference) {
  return isFilled(reference.packId) && isFilled(reference.sourceReference) && isFilled(reference.lastReviewed) && isFiniteConfidence(reference.confidence);
}
function isAssistanceEvidenceKind(value) {
  return typeof value === "string" && ASSISTANCE_EVIDENCE_KINDS.includes(value);
}
function isInvalidityReviewRuleFamily(value) {
  return INVALIDITY_REVIEW_RULE_FAMILIES.includes(value);
}
function isInvalidityReviewScenario(value) {
  return INVALIDITY_REVIEW_SCENARIOS.includes(value);
}
function isInvalidityReviewParticipantRole(value) {
  return INVALIDITY_REVIEW_PARTICIPANT_ROLES.includes(value);
}
function isInvalidityReviewReasonCode(value) {
  return INVALIDITY_REVIEW_REASON_CODES.includes(value);
}
function isInvalidityPrerequisiteStatusCode(value) {
  return INVALIDITY_PREREQUISITE_STATUS_CODES.includes(value);
}
function minimumInvalidityConfidence(value) {
  return minimumCountryRuleConfidence(value);
}
export {
  evaluateInvalidityReview
};
