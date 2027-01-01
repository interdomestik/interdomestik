import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkReleaseOwnerAnchors,
  checkReleaseOwnerPrefixes,
} from '../src/release-foreign-owner-admissions';
import { matchesK1Catalog } from '../src/release-k1-catalog';
import { k1PolicyAndPrivilegeShapeAfterPrivacyCopy } from '../src/release-k1-pins';
import {
  privacyRightsAfter0133,
  privacyRightsAfter0134,
  sponsorMailOutcomesAnchor,
} from '../src/release-privacy-owner-pins';
import {
  afterPrivacyRightsCatalog,
  inconsistent,
  k1Environments,
  k1OfficeCatalog,
  readOwnerAdmissionJournal,
  releaseOwnerIdentities,
  unadmitted,
  verifyPrivacyRights,
  withDivergentAnchorTimestamp,
} from './release-owner-admission.fixture';

test('0135 admits pinned privacy rights', async () => {
  await verifyPrivacyRights(136, 4, privacyRightsAfter0134);
  await assert.rejects(verifyPrivacyRights(136, 4, privacyRightsAfter0133), unadmitted);
  await assert.rejects(verifyPrivacyRights(136, 3, privacyRightsAfter0134), unadmitted);
});

test('0135 admits the expected journal prefixes and refuses a divergent sponsor mail anchor', () => {
  const entries = readOwnerAdmissionJournal().entries.slice(0, sponsorMailOutcomesAnchor.idx + 1);
  const identities = releaseOwnerIdentities;
  assert.equal(entries.length, 136);
  assert.doesNotThrow(() => checkReleaseOwnerAnchors(entries.slice(0, 135)));
  assert.doesNotThrow(() => checkReleaseOwnerPrefixes(identities, 135));
  for (const count of [135, 136]) {
    assert.throws(
      () => checkReleaseOwnerPrefixes({ ...identities, privacyMapRevision: 135 }, count),
      inconsistent
    );
  }
  const divergent = withDivergentAnchorTimestamp(entries, sponsorMailOutcomesAnchor.idx);
  assert.throws(() => checkReleaseOwnerAnchors(divergent), inconsistent);
  for (const patch of [{ idx: 134 }, { tag: '0135_not_sponsor_mail' }, { hash: '0'.repeat(64) }]) {
    const patched = [...entries.slice(0, -1), { ...sponsorMailOutcomesAnchor, ...patch }];
    assert.throws(() => checkReleaseOwnerAnchors(patched), inconsistent);
  }
});

test('K1 admits the privacy-copy catalog at ledger counts 135 and 136', () => {
  for (const environment of k1Environments) {
    const catalog = k1OfficeCatalog(environment);
    const afterPrivacyRights = afterPrivacyRightsCatalog(catalog);
    const afterPrivacyCopy = {
      ...catalog,
      policies: k1PolicyAndPrivilegeShapeAfterPrivacyCopy.policies[environment],
      privileges: k1PolicyAndPrivilegeShapeAfterPrivacyCopy.privileges,
    };
    for (const count of [135, 136]) {
      assert.equal(matchesK1Catalog(afterPrivacyCopy, count), true);
      assert.equal(matchesK1Catalog(afterPrivacyRights, count), false);
      assert.equal(
        matchesK1Catalog({ ...afterPrivacyCopy, privileges: '0'.repeat(32) }, count),
        false
      );
    }
  }
});
