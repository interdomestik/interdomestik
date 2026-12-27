import {
  checkPrivacyOwnerAnchors,
  checkPrivacyOwnerPrefix,
} from '../src/release-privacy-owner-admission';
import {
  privacyOwnerRoutines,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
} from '../src/release-privacy-owner-pins';
import { readReleaseJournal as readStagingJournal } from '../src/release-migration-journal';
import { readReleaseJournal } from '../src/release-runtime-grants-migrations';
import { validatePg17FreshJournal } from '../src/staging-pg17-fresh-release';
import { folder, policy } from './pg/release-migration-journal.fixture';
import assert from 'node:assert/strict';
import test from 'node:test';

import { matchesK1Catalog } from '../src/release-k1-catalog';
import { checkK1OwnerPrefix } from '../src/release-k1-owner-admission';
import {
  k1Anchor,
  k1OfficeIdx,
  k1OfficeRoutines,
  k1PolicyAndPrivilegeShape,
  k1PolicyAndPrivilegeShapeAfterOffice,
  k1Routines,
} from '../src/release-k1-pins';
import {
  checkOfficeOwnerAnchor,
  checkOfficeOwnerPrefix,
} from '../src/release-office-owner-admission';
import { officeOwnerAnchor, officeOwnerRoutines } from '../src/release-office-owner-pins';

const inconsistent = /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u;

test('Billing owns no routine before 0129 and exactly the pinned routines after it', () => {
  assert.doesNotThrow(() => checkOfficeOwnerPrefix(0, officeOwnerAnchor.idx));
  assert.throws(() => checkOfficeOwnerPrefix(1, officeOwnerAnchor.idx), inconsistent);
  assert.doesNotThrow(() =>
    checkOfficeOwnerPrefix(officeOwnerRoutines.length, officeOwnerAnchor.idx + 1)
  );
  assert.throws(
    () => checkOfficeOwnerPrefix(officeOwnerRoutines.length - 1, officeOwnerAnchor.idx + 1),
    inconsistent
  );
});

test('the 0129 anchor must match the journal entry exactly', () => {
  const entries = Array.from({ length: officeOwnerAnchor.idx + 1 }, (_, idx) =>
    idx === officeOwnerAnchor.idx ? { ...officeOwnerAnchor } : { idx, tag: 't', when: 0, hash: '' }
  );
  assert.doesNotThrow(() => checkOfficeOwnerAnchor(entries));
  assert.doesNotThrow(() => checkOfficeOwnerAnchor(entries.slice(0, -1)));
  entries[officeOwnerAnchor.idx] = { ...officeOwnerAnchor, hash: '0'.repeat(64) };
  assert.throws(() => checkOfficeOwnerAnchor(entries), inconsistent);
});

test('K1 admits two more routines only from 0129 on, and keeps the fence pins before it', () => {
  assert.doesNotThrow(() => checkK1OwnerPrefix(k1Routines.length, k1Anchor.idx + 1));
  assert.doesNotThrow(() => checkK1OwnerPrefix(k1Routines.length, k1OfficeIdx));
  assert.throws(() => checkK1OwnerPrefix(k1Routines.length, k1OfficeIdx + 1), inconsistent);
  assert.doesNotThrow(() =>
    checkK1OwnerPrefix(k1Routines.length + k1OfficeRoutines.length, k1OfficeIdx + 1)
  );
  const before = {
    environment: 'stock' as const,
    policies: k1PolicyAndPrivilegeShape.policies.stock,
    privileges: k1PolicyAndPrivilegeShape.privileges,
  };
  assert.equal(matchesK1Catalog({ ...before, office: false }, k1OfficeIdx), true);
  // The 0128 shape is not the 0129 shape (negative control in both directions).
  assert.equal(matchesK1Catalog({ ...before, office: true }, k1OfficeIdx), false);
  const after = {
    environment: 'stock' as const,
    policies: k1PolicyAndPrivilegeShapeAfterOffice.policies.stock,
    privileges: k1PolicyAndPrivilegeShapeAfterOffice.privileges,
  };
  assert.equal(matchesK1Catalog({ ...after, office: true }, k1OfficeIdx + 1), true);
  assert.equal(matchesK1Catalog({ ...after, office: false }, k1OfficeIdx + 1), false);
  const shaped = k1PolicyAndPrivilegeShapeAfterOffice.policies.supabaseShaped;
  assert.equal(
    matchesK1Catalog({ ...after, environment: 'supabaseShaped', office: true }, k1OfficeIdx + 1),
    false
  );
  assert.equal(
    matchesK1Catalog(
      { ...after, environment: 'supabaseShaped', policies: shaped, office: true },
      k1OfficeIdx + 1
    ),
    true
  );
});

const md5 = /^[0-9a-f]{32}$/u;

test('every 0129 pin holds a measured md5, never a placeholder', () => {
  const pins = [
    ...officeOwnerRoutines.map(({ signature, definition }) => [signature, definition]),
    ...k1OfficeRoutines.map(({ signature, definition }) => [signature, definition]),
    ...k1Routines.flatMap(routine =>
      'office_definition' in routine ? [[routine.signature, routine.office_definition]] : []
    ),
    ['K1 stock policies', k1PolicyAndPrivilegeShapeAfterOffice.policies.stock],
    ['K1 shaped policies', k1PolicyAndPrivilegeShapeAfterOffice.policies.supabaseShaped],
    ['K1 privileges', k1PolicyAndPrivilegeShapeAfterOffice.privileges],
  ];
  // 0129 changes every 0126 routine, so each one carries a second definition.
  assert.equal(
    pins.length,
    officeOwnerRoutines.length + k1OfficeRoutines.length + k1Routines.length + 3
  );
  for (const [name, value] of pins) assert.match(value, md5, name);
  // Negative control: the former unmeasured literal never passes this check.
  assert.doesNotMatch('MEASURE_ON_Z620', md5);
});

test('0130 and 0131 require the exact privacy journal anchors and all 15 routine identities', () => {
  const { entries } = readReleaseJournal(folder, policy, {
    candidateRoot: folder,
    policyRoot: folder,
  });
  assert.doesNotThrow(() => checkPrivacyOwnerAnchors(entries));
  assert.equal(new Set(privacyOwnerRoutines.map(pin => pin.signature)).size, 15);
  assert.doesNotThrow(() => checkPrivacyOwnerPrefix(0, privacyRequestsAnchor.idx));
  for (const anchor of [privacyRequestsAnchor, privacyReadRightsAnchor]) {
    const divergent = entries.map(entry =>
      entry.idx === anchor.idx ? { ...entry, when: entry.when + 1 } : entry
    );
    assert.throws(() => checkPrivacyOwnerAnchors(divergent), /LEDGER_INCONSISTENT/u);
    assert.throws(() => checkPrivacyOwnerPrefix(13, anchor.idx + 1), /LEDGER_INCONSISTENT/u);
    assert.doesNotThrow(() => checkPrivacyOwnerPrefix(15, anchor.idx + 1));
  }
  for (const environment of ['stock', 'supabaseShaped'] as const) {
    const catalog = {
      environment,
      office: true,
      policies: k1PolicyAndPrivilegeShapeAfterOffice.policies[environment],
      privileges: k1PolicyAndPrivilegeShapeAfterOffice.privileges,
    };
    assert.equal(matchesK1Catalog(catalog, privacyRequestsAnchor.idx + 1), true);
    assert.equal(matchesK1Catalog(catalog, privacyReadRightsAnchor.idx + 1), false);
  }
});

test('the fresh-release journal passes the pinned preflight without connecting', () => {
  validatePg17FreshJournal(
    readStagingJournal(folder, policy, { candidateRoot: folder, policyRoot: folder })
  );
});
