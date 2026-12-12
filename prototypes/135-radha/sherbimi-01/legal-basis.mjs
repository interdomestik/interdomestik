// ../../../../private/tmp/interdomestik-svc01-b254e33/types.ts
var MINIMUM_COUNTRY_RULE_CONFIDENCE = 0.8;

// ../../../../private/tmp/interdomestik-svc01-b254e33/rules/constants.ts
var DEFAULT_ASSISTANCE_RETENTION_POLICY = "help_now_free_zone_aggregate_v1";
var DEFAULT_ASSISTANCE_PROVENANCE = {
  source: "rules",
  generatedBy: "domain-assistance"
};

// ../../../../private/tmp/interdomestik-svc01-b254e33/rules/disclaimers.ts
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

// ../../../../private/tmp/interdomestik-svc01-b254e33/rules/outcomes.ts
function createAssistanceOutcome(input) {
  const provenance = input.provenance ?? DEFAULT_ASSISTANCE_PROVENANCE;
  const aiFinalDecisionAttempted = input.aiFinalDecisionAttempted === true || provenance.source === "ai_assisted" && input.humanReviewRequired !== true;
  const kind = aiFinalDecisionAttempted ? "manual_review_required" : input.kind;
  const reasons = [
    ...input.reasons ?? [],
    ...aiFinalDecisionAttempted ? [
      {
        code: "ai_final_decision_blocked",
        messageKey: "assistance.ai.finalDecisionBlocked"
      }
    ] : []
  ];
  return {
    kind,
    zone: input.zone,
    reasons,
    evidence: input.evidence ?? [],
    countryRuleMetadata: input.countryRuleMetadata ?? [],
    humanReviewRequired: input.humanReviewRequired === true || aiFinalDecisionAttempted,
    disclaimers: input.disclaimers ?? getRequiredDisclaimerCodes(input.zone),
    provenance,
    piiClassification: input.piiClassification ?? "identifier_minimal",
    createdAt: input.createdAt
  };
}

// ../../../../private/tmp/interdomestik-svc01-b254e33/rules/country-rules.ts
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

// ../../../../private/tmp/interdomestik-svc01-b254e33/rules/legal-basis.ts
var LEGAL_BASIS_RULE_FAMILIES = [
  "traffic_liability_basis",
  "insurance_coverage_basis",
  "cross_border_recovery_basis"
];
var LEGAL_BASIS_SCENARIOS = [
  "traffic_collision",
  "cross_border_collision",
  "coverage_dispute"
];
var LEGAL_BASIS_PARTICIPANT_ROLES = [
  "member_driver",
  "member_passenger",
  "member_owner",
  "counterparty_driver"
];
var LEGAL_BASIS_JURISDICTION_ROLES = [
  "incident_country",
  "member_residence_country",
  "counterparty_country"
];
var LEGAL_BASIS_RULE_CONCLUSIONS = [
  "legal_basis_precheck_supported",
  "legal_basis_precheck_unsupported",
  "professional_review_required"
];
function evaluateLegalBasisPrecheck(input) {
  const minimumConfidence = minimumLegalBasisConfidence(input.minimumConfidence);
  const jurisdiction = normalizeCountry(input.jurisdiction);
  const metadata = completeMetadataFromRules(input.rules);
  const base = {
    minimumConfidence,
    countryRuleMetadata: metadata,
    jurisdiction,
    scenario: input.scenario,
    participantRole: input.participantRole,
    requestedRuleFamily: input.requestedRuleFamily
  };
  if (input.zone === "professional_recovery" || input.requiresProfessionalRecovery === true) {
    return legalBasisReadiness({
      ...base,
      kind: "requires_professional_recovery",
      outcomeKind: "requires_professional_recovery"
    });
  }
  if (input.zone !== "member") {
    return legalBasisReadiness({
      ...base,
      kind: "requires_member_zone",
      outcomeKind: "requires_member_zone"
    });
  }
  if (jurisdiction.length === 0) {
    return legalBasisReadiness({
      ...base,
      kind: "missing_jurisdiction",
      outcomeKind: "manual_review_required"
    });
  }
  if (!isLegalBasisRuleFamily(input.requestedRuleFamily)) {
    return legalBasisReadiness({
      ...base,
      kind: "unsupported_rule_family",
      outcomeKind: "uncertain"
    });
  }
  if (!isLegalBasisScenario(input.scenario)) {
    return legalBasisReadiness({
      ...base,
      kind: "unsupported_scenario",
      outcomeKind: "uncertain"
    });
  }
  if (!isLegalBasisParticipantRole(input.participantRole)) {
    return legalBasisReadiness({
      ...base,
      kind: "unsupported_role",
      outcomeKind: "uncertain"
    });
  }
  const applicableRules = input.rules.filter((rule) => isApplicableRule(rule, input, jurisdiction));
  const relevantRules = input.rules.filter((rule) => isRelevantLegalBasisRule(rule, input));
  if (applicableRules.length === 0) {
    return legalBasisReadiness({
      ...base,
      kind: "missing_rule",
      outcomeKind: "manual_review_required"
    });
  }
  if (applicableRules.some((rule) => !isCompleteCountryRuleMetadata(rule.metadata))) {
    return legalBasisReadiness({
      ...base,
      kind: "metadata_incomplete",
      outcomeKind: "manual_review_required"
    });
  }
  const applicableMetadata = applicableRules.map((rule) => rule.metadata);
  const metadataCountryMismatch = applicableRules.some((rule) => {
    return normalizeCountry(rule.metadata?.country) !== jurisdiction;
  });
  const conflictingSourceReferences = [
    ...input.conflictingSourceReferences ?? [],
    ...findContradictingSourceReferences(relevantRules)
  ];
  if (metadataCountryMismatch) {
    conflictingSourceReferences.push("legal-basis/metadata-country-mismatch");
  }
  if (applicableRules.some((rule) => rule.requiresProfessionalRecovery === true)) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: applicableMetadata,
      kind: "requires_professional_recovery",
      outcomeKind: "requires_professional_recovery"
    });
  }
  if (applicableRules.some((rule) => rule.ruleFamilySupported === false)) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: applicableMetadata,
      kind: "unsupported_rule_family",
      outcomeKind: "uncertain"
    });
  }
  if (applicableRules.some((rule) => rule.roleSupported === false)) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: applicableMetadata,
      kind: "unsupported_role",
      outcomeKind: "uncertain"
    });
  }
  if (input.requiresLegalInterpretation === true || applicableRules.some((rule) => rule.requiresLegalInterpretation === true)) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: applicableMetadata,
      kind: "out_of_scope",
      outcomeKind: "out_of_scope"
    });
  }
  if (applicableRules.some((rule) => rule.conclusion === "professional_review_required")) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: applicableMetadata,
      kind: "professional_review_required",
      outcomeKind: "manual_review_required"
    });
  }
  const readiness = evaluateCountryRuleReadiness({
    metadata: applicableMetadata,
    now: input.now,
    staleAfterDays: normalizeStaleAfterDays(input.staleAfterDays),
    minimumConfidence,
    supportedCountry: !applicableRules.some((rule) => rule.supportedCountry === false),
    scenarioSupported: !applicableRules.some((rule) => rule.scenarioSupported === false),
    conflictingSourceReferences
  });
  if (readiness.kind !== "ready") {
    return {
      ...base,
      kind: legalBasisKindFromCountryRule(readiness.kind),
      ready: false,
      outcomeKind: readiness.outcomeKind,
      humanReviewRequired: true,
      reasons: readiness.reasons,
      minimumConfidence: readiness.minimumConfidence,
      countryRuleMetadata: readiness.countryRuleMetadata,
      legalBasisCodes: [],
      requiredDisclaimers: getRequiredDisclaimerCodes("member")
    };
  }
  if (applicableRules.some((rule) => rule.conclusion !== "legal_basis_precheck_supported")) {
    return legalBasisReadiness({
      ...base,
      countryRuleMetadata: readiness.countryRuleMetadata,
      kind: "unsupported_legal_basis",
      outcomeKind: "manual_review_required"
    });
  }
  return {
    ...base,
    kind: "ready",
    ready: true,
    outcomeKind: "eligible",
    humanReviewRequired: false,
    reasons: [
      {
        code: "legal_basis_precheck_supported",
        messageKey: "assistance.legalBasis.precheckSupported"
      }
    ],
    minimumConfidence: readiness.minimumConfidence,
    countryRuleMetadata: readiness.countryRuleMetadata,
    legalBasisCodes: legalBasisCodes(applicableRules),
    requiredDisclaimers: getRequiredDisclaimerCodes("member")
  };
}
function createLegalBasisPack(input) {
  const readiness = evaluateLegalBasisPrecheck({
    ...input,
    zone: "member"
  });
  const outcome = createAssistanceOutcome({
    kind: readiness.outcomeKind,
    zone: "member",
    reasons: readiness.reasons,
    evidence: input.evidence,
    countryRuleMetadata: readiness.countryRuleMetadata,
    humanReviewRequired: readiness.humanReviewRequired,
    disclaimers: readiness.requiredDisclaimers,
    provenance: input.provenance,
    piiClassification: input.piiClassification ?? "identifier_minimal",
    createdAt: input.createdAt
  });
  const requiredHumanReview = readiness.humanReviewRequired || outcome.humanReviewRequired;
  return {
    packId: input.packId,
    packType: "legal_basis",
    outcome,
    zone: "member",
    inputsSummary: [
      { code: readiness.jurisdiction ? `country:${readiness.jurisdiction}` : "country:unknown" },
      { code: `legal_basis_scenario:${readiness.scenario}` },
      { code: `legal_basis_role:${readiness.participantRole}` },
      { code: `legal_basis_rule_family:${readiness.requestedRuleFamily}` }
    ],
    requiredDisclaimers: readiness.requiredDisclaimers,
    requiredHumanReview,
    countryRuleMetadata: readiness.countryRuleMetadata,
    piiClassification: input.piiClassification ?? "identifier_minimal",
    retentionPolicyKey: DEFAULT_ASSISTANCE_RETENTION_POLICY,
    provenance: input.provenance ?? DEFAULT_ASSISTANCE_PROVENANCE,
    legalBasisCodes: readiness.legalBasisCodes
  };
}
function legalBasisReadiness(params) {
  return {
    kind: params.kind,
    ready: false,
    outcomeKind: params.outcomeKind,
    humanReviewRequired: true,
    reasons: [
      {
        code: `legal_basis_${params.kind}`,
        messageKey: `assistance.legalBasis.${params.kind}`
      }
    ],
    minimumConfidence: params.minimumConfidence,
    countryRuleMetadata: params.countryRuleMetadata,
    jurisdiction: params.jurisdiction,
    scenario: params.scenario,
    participantRole: params.participantRole,
    requestedRuleFamily: params.requestedRuleFamily,
    legalBasisCodes: [],
    requiredDisclaimers: getRequiredDisclaimerCodes("member")
  };
}
function isRelevantLegalBasisRule(rule, input) {
  return rule.scenario === input.scenario && rule.participantRole === input.participantRole && rule.ruleFamily === input.requestedRuleFamily;
}
function isApplicableRule(rule, input, jurisdiction) {
  return normalizeCountry(rule.country) === jurisdiction && rule.jurisdictionRole === "incident_country" && rule.scenario === input.scenario && rule.participantRole === input.participantRole && rule.ruleFamily === input.requestedRuleFamily;
}
function legalBasisCodes(rules) {
  return rules.map((rule) => rule.conclusion).filter(
    (conclusion) => conclusion != null && conclusion !== "professional_review_required"
  );
}
function legalBasisKindFromCountryRule(kind) {
  if (kind === "missing") {
    return "missing_rule";
  }
  return kind;
}
function completeMetadataFromRules(rules) {
  return rules.map((rule) => rule.metadata).filter((metadata) => isCompleteCountryRuleMetadata(metadata));
}
function findContradictingSourceReferences(rules) {
  const conclusionGroups = /* @__PURE__ */ new Map();
  for (const rule of rules) {
    if (rule.conclusion == null) {
      continue;
    }
    const subject = conclusionSubject(rule);
    const group = conclusionGroups.get(subject) ?? {
      conclusions: /* @__PURE__ */ new Set(),
      sourceReferences: []
    };
    group.conclusions.add(rule.conclusion);
    if (isCompleteCountryRuleMetadata(rule.metadata)) {
      group.sourceReferences.push(rule.metadata.sourceReference);
    }
    conclusionGroups.set(subject, group);
  }
  return [...conclusionGroups.values()].filter((group) => group.conclusions.size > 1).flatMap((group) => group.sourceReferences);
}
function conclusionSubject(rule) {
  const explicitSubject = rule.conclusionSubject?.trim();
  if (explicitSubject != null && explicitSubject.length > 0) {
    return explicitSubject;
  }
  return `${rule.jurisdictionRole}:${normalizeCountry(rule.country)}:${rule.scenario}:${rule.participantRole}:${rule.ruleFamily}`;
}
function isCompleteCountryRuleMetadata(metadata) {
  if (metadata == null) {
    return false;
  }
  return hasNonEmptyString(metadata.country) && hasNonEmptyString(metadata.sourceReference) && hasNonEmptyString(metadata.owner) && hasNonEmptyString(metadata.lastReviewed) && typeof metadata.confidence === "number" && Number.isFinite(metadata.confidence);
}
function isLegalBasisRuleFamily(value) {
  return LEGAL_BASIS_RULE_FAMILIES.includes(value);
}
function isLegalBasisScenario(value) {
  return LEGAL_BASIS_SCENARIOS.includes(value);
}
function isLegalBasisParticipantRole(value) {
  return LEGAL_BASIS_PARTICIPANT_ROLES.includes(value);
}
function minimumLegalBasisConfidence(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    return MINIMUM_COUNTRY_RULE_CONFIDENCE;
  }
  return Math.max(value, MINIMUM_COUNTRY_RULE_CONFIDENCE);
}
function normalizeStaleAfterDays(value) {
  if (value == null) {
    return void 0;
  }
  return Number.isFinite(value) && value > 0 ? value : void 0;
}
function hasNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}
function normalizeCountry(country) {
  return country?.trim().toUpperCase() ?? "";
}
export {
  LEGAL_BASIS_JURISDICTION_ROLES,
  LEGAL_BASIS_PARTICIPANT_ROLES,
  LEGAL_BASIS_RULE_CONCLUSIONS,
  LEGAL_BASIS_RULE_FAMILIES,
  LEGAL_BASIS_SCENARIOS,
  createLegalBasisPack,
  evaluateLegalBasisPrecheck
};
