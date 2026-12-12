// Local, non-persisted routing for the prototype. No scenario enables EAS.
export const choices = {
  danger: { injured: 'urgent', onlyDamage: 'vehicle', uncertain: 'urgent' },
  vehicle: { movable: 'country', unsafe: 'unsafeVehicle', uncertain: 'unsafeVehicle' },
  country: { mk: 'triggers', other: 'outside', uncertain: 'outside' },
  triggers: { hasStop: 'police', noStop: 'verify', uncertain: 'confirm' },
};

export function nextStep(stage, answer) {
  const options = Object.hasOwn(choices, stage) ? choices[stage] : null;
  return options && Object.hasOwn(options, answer) ? options[answer] : null;
}

export const countryPack = {
  country: 'MK',
  languages: ['sq', 'mk', 'en', 'sr'],
  version: 'S06-MK-2026-12-04',
  ownerRoles: ['Product', 'Legal', 'Operations'],
  ownerApproval: 'pending',
  lastApprovedReviewOn: null,
  sourcesCheckedOn: '2026-12-04',
  releasePosture: 'dark',
  operatingEvidence: 'pending',
};

export const sources = {
  emergencies: {
    url: 'https://cuk.gov.mk/Page/Contact',
    language: 'mk',
    confidence: 'official-operator',
    phone: '112',
  },
  police: {
    url: 'https://aek.mk/wp-content/uploads/2026/08/План-за-нумерација.pdf#page=10',
    language: 'mk',
    confidence: 'official-regulator',
    phone: '192',
  },
  incidentLaw: {
    url: 'https://portal.mdt.gov.mk/post-body-files/zakoni-mvr-file-V3tX.pdf#page=90',
    language: 'mk',
    confidence: 'official-reference-pending-legal-review',
  },
  incident: {
    url: 'https://www.nibm.com.mk/NBO.nsf/allLang/B3CD767928B3FDF5C12579720046828F',
    language: 'en',
    confidence: 'institutional-guidance-pending-legal-review',
  },
};
