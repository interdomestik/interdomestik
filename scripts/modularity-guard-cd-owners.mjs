/** @type {ReadonlyArray<readonly [RegExp, string]>} */
export const CD_STRUCTURED_OWNERS = [
  [/^\.github\/actions\/build-attested-image\/action\.yml$/u, 'cd-image-attestation-contract'],
  [/^\.github\/actions\/prepare-release\/action\.yml$/u, 'cd-release-preparation-contract'],
  [/^\.github\/actions\/verify-release-handoff\/action\.yml$/u, 'cd-release-handoff-contract'],
  [/^\.github\/actions\/verify-production\/action\.yml$/u, 'cd-production-verification-contract'],
  [
    /^\.github\/actions\/trigger-digest-verified-deploy\/action\.yml$/u,
    'cd-deploy-env-scope-contract',
  ],
];
