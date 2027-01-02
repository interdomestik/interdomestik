import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkReleaseOwnerAnchors,
  checkReleaseOwnerPrefixes,
} from '../src/release-foreign-owner-admissions';
import { matchesK1Catalog } from '../src/release-k1-catalog';
import { k1PolicyAndPrivilegeShapeAfterPrivacyCopy } from '../src/release-k1-pins';
import { sha256 } from '../src/release-migration-journal';
import {
  leadPaymentSaleAnchor,
  privacyRightsAfter0134,
  privacyRightsAfter0136,
} from '../src/release-privacy-owner-pins';
import { validatePg17FreshJournal } from '../src/staging-pg17-fresh-release';
import {
  afterPrivacyRightsCatalog,
  inconsistent,
  k1Environments,
  k1OfficeCatalog,
  readFreshAdmissionJournal,
  readOwnerAdmissionJournal,
  releaseOwnerIdentities,
  unadmitted,
  verifyPrivacyRights,
  withDivergentAnchorTimestamp,
} from './release-owner-admission.fixture';

test('0136 admits its measured privacy rights and refuses ledger 138', async () => {
  await verifyPrivacyRights(137, 4, privacyRightsAfter0136);
  await assert.rejects(verifyPrivacyRights(137, 3, privacyRightsAfter0136), unadmitted);
  await assert.rejects(verifyPrivacyRights(138, 4, privacyRightsAfter0136), inconsistent);
});

test('0136 changes the privacy rights, so the rights after 0134 are refused', async () => {
  await assert.rejects(verifyPrivacyRights(137, 4, privacyRightsAfter0134), unadmitted);
});

test('0136 admits the expected journal prefixes and refuses a divergent lead payment anchor', () => {
  const { entries } = readOwnerAdmissionJournal();
  const identities = releaseOwnerIdentities;
  assert.equal(entries.length, 137);
  for (const count of [136, 137]) {
    assert.doesNotThrow(() => checkReleaseOwnerAnchors(entries.slice(0, count)));
    assert.doesNotThrow(() => checkReleaseOwnerPrefixes(identities, count));
    assert.throws(
      () => checkReleaseOwnerPrefixes({ ...identities, privacyMapRevision: 136 }, count),
      inconsistent
    );
  }
  assert.throws(() => checkReleaseOwnerPrefixes(identities, 138), inconsistent);
  const divergent = withDivergentAnchorTimestamp(entries, leadPaymentSaleAnchor.idx);
  assert.throws(() => checkReleaseOwnerAnchors(divergent), inconsistent);
  for (const patch of [{ idx: 135 }, { tag: '0136_not_lead_payment' }, { hash: '0'.repeat(64) }]) {
    const patched = [...entries.slice(0, -1), { ...leadPaymentSaleAnchor, ...patch }];
    assert.throws(() => checkReleaseOwnerAnchors(patched), inconsistent);
  }
});

test('K1 admits the privacy-copy catalog at ledger count 137 and refuses 138', () => {
  for (const environment of k1Environments) {
    const catalog = k1OfficeCatalog(environment);
    const afterPrivacyCopy = {
      ...catalog,
      policies: k1PolicyAndPrivilegeShapeAfterPrivacyCopy.policies[environment],
      privileges: k1PolicyAndPrivilegeShapeAfterPrivacyCopy.privileges,
    };
    assert.equal(matchesK1Catalog(afterPrivacyCopy, 137), true);
    assert.equal(matchesK1Catalog(afterPrivacyRightsCatalog(catalog), 137), false);
    assert.equal(matchesK1Catalog({ ...afterPrivacyCopy, privileges: '0'.repeat(32) }, 137), false);
    assert.equal(matchesK1Catalog(afterPrivacyCopy, 138), false);
  }
});

test('the fresh-release preflight refuses a shortened or lengthened 0136 journal', () => {
  const journal = readFreshAdmissionJournal();
  const lastEntry = journal.entries.at(-1)!;
  const lastMigration = journal.migrations.at(-1)!;
  for (const candidate of [
    { entries: journal.entries.slice(0, -1), migrations: journal.migrations.slice(0, -1) },
    {
      entries: [
        ...journal.entries,
        { ...lastEntry, idx: lastEntry.idx + 1, when: lastEntry.when + 1 },
      ],
      migrations: [...journal.migrations, lastMigration],
    },
  ]) {
    const ledgerSha256 = sha256(JSON.stringify(candidate.entries));
    assert.throws(() => validatePg17FreshJournal({ ...journal, ...candidate, ledgerSha256 }), {
      message: 'STAGING_PG17_JOURNAL_REFUSED',
    });
  }
});
