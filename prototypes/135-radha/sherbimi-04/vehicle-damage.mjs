// Generated from Interdomestik b254e333acff0e85d6b3f58ab4ad8c8760a032e1.

// ../../../../../../../../../private/tmp/interdomestik-svc04-src.pTuseBLv/packages/domain-assistance/src/types.ts
var MINIMUM_COUNTRY_RULE_CONFIDENCE = 0.8;

// ../../../../../../../../../private/tmp/interdomestik-svc04-src.pTuseBLv/packages/domain-assistance/src/rules/disclaimers.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc04-src.pTuseBLv/packages/domain-assistance/src/rules/country-rules.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc04-src.pTuseBLv/packages/domain-assistance/src/rules/rule-utils.ts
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

// ../../../../../../../../../private/tmp/interdomestik-svc04-src.pTuseBLv/packages/domain-assistance/src/rules/vehicle-damage.ts
var VEHICLE_DAMAGE_RULE_FAMILIES = ["vehicle_damage_precheck"];
var VEHICLE_DAMAGE_SCENARIOS = [
  "traffic_collision_damage",
  "parked_vehicle_damage",
  "cross_border_collision_damage",
  "weather_or_road_damage"
];
var VEHICLE_DAMAGE_PARTICIPANT_ROLES = [
  "member_driver",
  "member_owner",
  "member_lessee",
  "member_passenger_owner"
];
var VEHICLE_DAMAGE_CATEGORY_CODES = [
  "panel_damage_reported",
  "structural_damage_reported",
  "total_loss_suspected",
  "drivability_compromised",
  "glass_only",
  "mechanical_damage_reported"
];
var VEHICLE_INSPECTION_READINESS_MARKERS = [
  "inspection_reference_present",
  "inspection_reference_needed",
  "damage_photo_reference_present",
  "repair_invoice_reference_present",
  "drivability_review_required"
];
var VEHICLE_REPAIR_ASSESSMENT_ROUTING_MARKERS = [
  "repair_assessment_review",
  "insurer_review_required",
  "bureau_reference_review",
  "professional_review_required"
];
var VEHICLE_DAMAGE_PRIVACY_ALIGNMENT = {
  processingPurpose: "vehicle_damage_precheck",
  documentProcessingConsentType: "document_upload_processing",
  aiExtractionConsentType: "ai_document_extraction",
  insurerSharingConsentType: "share_with_insurer",
  bureauSharingConsentType: "share_with_bureau",
  ordinaryDocumentSensitivity: "personal",
  legalDocumentSensitivity: "legal_professional_recovery",
  retentionPolicyKey: "member_assistance_vehicle_damage_v1"
};
var VEHICLE_DAMAGE_REQUIRED_DISCLAIMERS = [
  ...getRequiredDisclaimerCodes("member"),
  "not_repair_estimate",
  "not_diminished_value_valuation",
  "not_liability_assessment",
  "not_insurer_coverage_decision",
  "not_fraud_determination"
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
function evaluateVehicleDamagePrecheck(input) {
  const minimumConfidence = minimumVehicleDamageConfidence(input.minimumConfidence);
  const applicableJurisdictionCountry = normalizeCountry(input.applicableJurisdictionCountry);
  const incidentCountry = normalizeCountry(input.incidentCountry) || applicableJurisdictionCountry;
  const vehicleRegistrationCountry = normalizeCountry(input.vehicleRegistrationCountry);
  const insurerCountry = normalizeCountry(input.insurerCountry);
  const driverResidenceCountry = normalizeCountry(input.driverResidenceCountry);
  const metadata = completeMetadataFromRules(input.rules);
  const base = vehicleReadinessContext(input, {
    minimumConfidence,
    applicableJurisdictionCountry,
    incidentCountry,
    vehicleRegistrationCountry,
    insurerCountry,
    driverResidenceCountry,
    countryRuleMetadata: metadata,
    documentSensitivityClass: inferDocumentSensitivityClass(input.rules)
  });
  const closed = (kind, outcomeKind, countryRuleMetadata = base.countryRuleMetadata) => {
    return vehicleReadiness({
      ...base,
      countryRuleMetadata,
      kind,
      outcomeKind
    });
  };
  const inputFailure = vehicleInputFailure(input, base, closed);
  if (inputFailure != null) {
    return inputFailure;
  }
  const applicableRules = input.rules.filter(
    (rule) => isApplicableRule(rule, input, applicableJurisdictionCountry)
  );
  const relevantRules = input.rules.filter((rule) => isRelevantVehicleRule(rule, input));
  const ruleSelectionFailure = vehicleRuleSelectionFailure(applicableRules, closed);
  if (ruleSelectionFailure != null) {
    return ruleSelectionFailure;
  }
  const applicableMetadata = applicableRules.map((rule) => rule.metadata);
  const conflictingSourceReferences = vehicleConflictingSourceReferences({
    explicitReferences: input.conflictingSourceReferences,
    relevantRules,
    applicableRules,
    applicableJurisdictionCountry
  });
  const applicableRuleFailure = vehicleApplicableRuleFailure(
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
    return vehicleCountryRuleFailure(base, countryRuleReadiness2);
  }
  const damageCategoryCodes = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.damageCategoryCodes ?? [])
  );
  const inspectionReadinessMarkers = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.inspectionReadinessMarkers ?? [])
  );
  const repairAssessmentRoutingMarkers = uniqueNonEmptyStrings(
    applicableRules.flatMap((rule) => rule.repairAssessmentRoutingMarkers ?? [])
  );
  const outputFailure = vehicleOutputFailure(
    {
      damageCategoryCodes,
      inspectionReadinessMarkers,
      repairAssessmentRoutingMarkers,
      applicableRules,
      countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata
    },
    closed
  );
  if (outputFailure != null) {
    return outputFailure;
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
        code: "vehicle_damage_precheck_supported",
        messageKey: "assistance.vehicleDamage.supported"
      }
    ],
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    damageCategoryCodes,
    inspectionReadinessMarkers,
    repairAssessmentRoutingMarkers,
    evidenceReferences,
    requiredDisclaimers: VEHICLE_DAMAGE_REQUIRED_DISCLAIMERS,
    privacyAlignment: VEHICLE_DAMAGE_PRIVACY_ALIGNMENT,
    piiClassification: "incident_sensitive"
  };
}
function vehicleInputFailure(input, base, closed) {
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
  if (!isVehicleDamageRuleFamily(input.requestedRuleFamily)) {
    return closed("unsupported_rule_family", "uncertain");
  }
  if (!isVehicleDamageScenario(input.scenario)) {
    return closed("unsupported_scenario", "uncertain");
  }
  if (!isVehicleDamageParticipantRole(input.participantRole)) {
    return closed("unsupported_role", "uncertain");
  }
  return vehicleConsentOrScopeFailure(input, closed);
}
function vehicleConsentOrScopeFailure(input, closed) {
  if (input.healthEvidenceDetected === true) {
    return closed("health_evidence_requires_injury_review", "manual_review_required");
  }
  if (input.requiresPlateOcr === true || input.requiresVinOcr === true) {
    return closed("plate_or_vin_ocr_blocked", "manual_review_required");
  }
  if (isOutOfScopeVehicleAssessment(input)) {
    return closed("out_of_scope", "out_of_scope");
  }
  if (input.documentProcessingConsentRecorded !== true) {
    return closed("document_processing_consent_missing", "manual_review_required");
  }
  if (input.insurerSharingRequested === true && input.insurerSharingConsentRecorded !== true) {
    return closed("insurer_sharing_consent_missing", "manual_review_required");
  }
  if (input.bureauSharingRequested === true && input.bureauSharingConsentRecorded !== true) {
    return closed("bureau_sharing_consent_missing", "manual_review_required");
  }
  if (input.aiExtractionRequested === true && input.aiExtractionConsentRecorded !== true) {
    return closed("ai_extraction_consent_missing", "manual_review_required");
  }
  return null;
}
function vehicleRuleSelectionFailure(applicableRules, closed) {
  if (applicableRules.length === 0) {
    return closed("missing_rule", "manual_review_required");
  }
  if (applicableRules.some((rule) => !isCompleteCountryRuleMetadata(rule.metadata))) {
    return closed("metadata_incomplete", "manual_review_required");
  }
  return null;
}
function vehicleApplicableRuleFailure(applicableRules, applicableMetadata, closed) {
  if (applicableRules.some((rule) => rule.healthEvidenceDetected === true)) {
    return closed(
      "health_evidence_requires_injury_review",
      "manual_review_required",
      applicableMetadata
    );
  }
  if (applicableRules.some((rule) => rule.requiresPlateOcr === true || rule.requiresVinOcr === true)) {
    return closed("plate_or_vin_ocr_blocked", "manual_review_required", applicableMetadata);
  }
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
  if (applicableRules.some(isOutOfScopeVehicleAssessment)) {
    return closed("out_of_scope", "out_of_scope", applicableMetadata);
  }
  if (applicableRules.some((rule) => rule.requiresProfessionalReview === true)) {
    return closed("professional_review_required", "manual_review_required", applicableMetadata);
  }
  return null;
}
function vehicleCountryRuleFailure(base, countryRuleReadiness2) {
  return {
    ...base,
    kind: vehicleKindFromCountryRule(
      countryRuleReadiness2.kind
    ),
    ready: false,
    outcomeKind: countryRuleReadiness2.outcomeKind,
    humanReviewRequired: true,
    reasons: countryRuleReadiness2.reasons,
    minimumConfidence: countryRuleReadiness2.minimumConfidence,
    countryRuleMetadata: countryRuleReadiness2.countryRuleMetadata,
    damageCategoryCodes: [],
    inspectionReadinessMarkers: [],
    repairAssessmentRoutingMarkers: [],
    evidenceReferences: [],
    requiredDisclaimers: VEHICLE_DAMAGE_REQUIRED_DISCLAIMERS,
    privacyAlignment: VEHICLE_DAMAGE_PRIVACY_ALIGNMENT,
    piiClassification: "incident_sensitive"
  };
}
function vehicleOutputFailure(params, closed) {
  if (params.damageCategoryCodes.length === 0 || params.damageCategoryCodes.some((code) => !isVehicleDamageCategoryCode(code))) {
    return closed(
      "unsupported_damage_category",
      "manual_review_required",
      params.countryRuleMetadata
    );
  }
  if (params.inspectionReadinessMarkers.length === 0 || params.inspectionReadinessMarkers.some((marker) => !isVehicleInspectionReadinessMarker(marker))) {
    return closed(
      "unsupported_inspection_marker",
      "manual_review_required",
      params.countryRuleMetadata
    );
  }
  if (params.repairAssessmentRoutingMarkers.length === 0 || params.repairAssessmentRoutingMarkers.some(
    (marker) => !isVehicleRepairAssessmentRoutingMarker(marker)
  )) {
    return closed(
      "unsupported_routing_marker",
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
function vehicleReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: params.kind === "health_evidence_requires_injury_review" ? "health_evidence_requires_injury_review" : `vehicle_damage_${params.kind}`,
        messageKey: params.kind === "health_evidence_requires_injury_review" ? "assistance.vehicleDamage.healthEvidenceRequiresInjuryReview" : `assistance.vehicleDamage.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.countryRuleMetadata,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    vehicleRegistrationCountry: params.vehicleRegistrationCountry,
    insurerCountry: params.insurerCountry,
    driverResidenceCountry: params.driverResidenceCountry,
    jurisdictionTieBreakerReason: params.jurisdictionTieBreakerReason,
    scenario: params.scenario,
    participantRole: params.participantRole,
    requestedRuleFamily: params.requestedRuleFamily,
    damageCategoryCodes: [],
    inspectionReadinessMarkers: [],
    repairAssessmentRoutingMarkers: [],
    evidenceReferences: [],
    requiredDisclaimers: VEHICLE_DAMAGE_REQUIRED_DISCLAIMERS,
    privacyAlignment: VEHICLE_DAMAGE_PRIVACY_ALIGNMENT,
    documentSensitivityClass: params.documentSensitivityClass,
    piiClassification: "incident_sensitive"
  };
}
function vehicleReadinessContext(input, params) {
  return {
    requestedRuleFamily: input.requestedRuleFamily,
    participantRole: input.participantRole,
    scenario: input.scenario,
    applicableJurisdictionCountry: params.applicableJurisdictionCountry,
    incidentCountry: params.incidentCountry,
    vehicleRegistrationCountry: params.vehicleRegistrationCountry,
    insurerCountry: params.insurerCountry,
    driverResidenceCountry: params.driverResidenceCountry,
    jurisdictionTieBreakerReason: input.jurisdictionTieBreakerReason,
    countryRuleMetadata: params.countryRuleMetadata,
    minimumConfidence: params.minimumConfidence,
    documentSensitivityClass: params.documentSensitivityClass
  };
}
function jurisdictionTieBreakerRequired(countries) {
  const comparedCountries = [
    countries.incidentCountry,
    countries.vehicleRegistrationCountry,
    countries.insurerCountry
  ].filter((country) => country.length > 0);
  return comparedCountries.some((country) => country !== countries.applicableJurisdictionCountry);
}
function vehicleConflictingSourceReferences(params) {
  const sourceReferences = [
    ...params.explicitReferences ?? [],
    ...findContradictingSourceReferences(params.relevantRules)
  ];
  const hasCountryMismatch = params.applicableRules.some((rule) => {
    return normalizeCountry(rule.metadata?.country) !== params.applicableJurisdictionCountry;
  });
  if (hasCountryMismatch) {
    sourceReferences.push("vehicle-damage/metadata-country-mismatch");
  }
  return sourceReferences;
}
function isRelevantVehicleRule(rule, input) {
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
function vehicleKindFromCountryRule(kind) {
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
    const damageCodeSets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.damageCategoryCodes ?? []).join("|"))
    );
    const inspectionSets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.inspectionReadinessMarkers ?? []).join("|"))
    );
    const routingSets = new Set(
      group.map((rule) => uniqueNonEmptyStrings(rule.repairAssessmentRoutingMarkers ?? []).join("|"))
    );
    if (damageCodeSets.size <= 1 && inspectionSets.size <= 1 && routingSets.size <= 1) {
      return [];
    }
    return group.flatMap((rule) => {
      return isCompleteCountryRuleMetadata(rule.metadata) ? [rule.metadata.sourceReference] : [];
    });
  });
}
function isOutOfScopeVehicleAssessment(input) {
  return [
    input.requiresRepairCostValuation,
    input.requiresDiminishedValueValuation,
    input.requiresLiabilityAssessment,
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
  return rules.some(
    (rule) => rule.documentSensitivityClass === VEHICLE_DAMAGE_PRIVACY_ALIGNMENT.legalDocumentSensitivity
  ) ? VEHICLE_DAMAGE_PRIVACY_ALIGNMENT.legalDocumentSensitivity : VEHICLE_DAMAGE_PRIVACY_ALIGNMENT.ordinaryDocumentSensitivity;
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
function isVehicleDamageRuleFamily(value) {
  return VEHICLE_DAMAGE_RULE_FAMILIES.includes(value);
}
function isVehicleDamageScenario(value) {
  return VEHICLE_DAMAGE_SCENARIOS.includes(value);
}
function isVehicleDamageParticipantRole(value) {
  return VEHICLE_DAMAGE_PARTICIPANT_ROLES.includes(value);
}
function isVehicleDamageCategoryCode(value) {
  return VEHICLE_DAMAGE_CATEGORY_CODES.includes(value);
}
function isVehicleInspectionReadinessMarker(value) {
  return VEHICLE_INSPECTION_READINESS_MARKERS.includes(value);
}
function isVehicleRepairAssessmentRoutingMarker(value) {
  return VEHICLE_REPAIR_ASSESSMENT_ROUTING_MARKERS.includes(
    value
  );
}
function minimumVehicleDamageConfidence(value) {
  return minimumCountryRuleConfidence(value);
}
export {
  evaluateVehicleDamagePrecheck
};
