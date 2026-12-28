// Direct SQL checks and driver doubles exercise the database package itself.
// Pin both ends of each edge. None can supply an application transaction.
const database = 'packages/database/test/';
const sales = 'packages/domain-membership-billing/src/test/__tests__/individual-sales/';
const controls = new Map();
function control(file, lines, target, name, purpose) {
  for (const line of lines) {
    controls.set(file + ':' + line, {
      target: 'packages/database/src/' + target + '.ts',
      name,
      purpose,
    });
  }
}

control(
  database + 'domain-event-relay-selection.test.ts',
  [85],
  'domain-event-relay',
  'selectDomainEventsForRelay',
  'owner timezone SQL'
);
control(
  database + 'domain-event-relay-selection.test.ts',
  [106, 124, 142, 156, 176, 196, 212, 221, 234, 242, 255],
  'domain-event-relay',
  'selectDomainEventsForRelay',
  'relay double'
);
control(
  database + 'transaction-lifetime.test.ts',
  [80, 96, 109, 126, 141, 155, 198, 229],
  'transaction-lifetime',
  'withTransactionLifetime',
  'deferred driver double'
);
control(
  database + 'seed-cleanup.test.ts',
  [15, 36, 54],
  'seed-utils/cleanup',
  'cleanupByPrefixes',
  'seed double'
);
control(
  database + 'draft-claim-attachment-rls.proof.ts',
  [180, 199],
  'claim-evidence-object-lock',
  'lockClaimEvidenceObjects',
  'isolation and lock ordering'
);
control(
  database + 'wp11-claim-recovery-coverage-rls.test.ts',
  [52],
  'sponsor-locks',
  'lockSponsorPerson',
  'competing entitlement writer'
);
// The K1 upgrade checks the reserved scratch catalog, then rolls back a
// deliberately divergent catalog on that same handle before the login races.
const k1 = database + 'k1-role-writer-catalog.fixture.ts';
control(k1, [12, 17], 'release-journal-ledger', 'inReleaseTransaction', 'K1 catalog rollback');
control(k1, [14, 20], 'release-k1-owner-admission', 'verifyK1ExpandShape', 'K1 catalog inspection');
// WP-13c checks admission, rolls back injected drift, and measures rights on
// reserved scratch sessions. These calls do not supply an application transaction.
const privacy = 'packages/database/test/pg/privacy-read-release.proof.ts';
control(
  privacy,
  [120, 141],
  'release-journal-ledger',
  'inReleaseTransaction',
  'privacy scratch transaction'
);
control(
  privacy,
  [124],
  'release-foreign-owner-admissions',
  'observeReleasePublicSchema',
  'privacy catalog inspection'
);
control(
  privacy,
  [125],
  'release-journal-ledger',
  'verifiedReleaseLedger',
  'privacy ledger inspection'
);
control(
  privacy,
  [128],
  'release-privacy-owner-admission',
  'verifyPrivacyOwnerRights',
  'privacy admission inspection'
);
control(
  privacy,
  [143],
  'release-privacy-owner-admission',
  'queryPrivacyRights',
  'privacy rights measurement'
);
for (const [file, line] of [
  ['runtime-grants-fixture.ts', 45],
  ['e2e-runtime-role-grants.test.ts', 34],
])
  control(
    database + file,
    [line],
    'release-runtime-acl',
    'inspectReleaseRuntimeAcl',
    'release ACL inspection'
  );
for (const [file, writes, reads] of [
  [database + 'exchange-rates-sale.fixture.ts', [70], []],
  [database + 'exchange-rate-verifications.fixture.ts', [38], []],
  [database + 'exchange-rates-release.fixture.ts', [35, 55], [39, 51]],
  [sales + 'individual-sales.test-support.ts', [110], []],
  [sales + 'rate-limit-release.test-support.ts', [29, 253, 282], [33, 167]],
]) {
  control(
    file,
    writes,
    'scripts/rate-verification-limit',
    'setRateVerificationLimit',
    'release writer'
  );
  control(
    file,
    reads,
    'scripts/rate-verification-limit',
    'checkRateVerificationLimitReceipt',
    'release receipt'
  );
}

export function selectedControls(files) {
  return new Map([...controls].filter(([site]) => files.has(site.split(':')[0])));
}
