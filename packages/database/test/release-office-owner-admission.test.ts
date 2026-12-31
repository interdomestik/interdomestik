import {
  checkPrivacyOwnerAnchors,
  checkPrivacyOwnerPrefix,
  verifyPrivacyOwnerRights,
} from '../src/release-privacy-owner-admission';
import {
  deliveryOutcomesAnchor,
  privacyCopyAnchor,
  privacyOwnerRoutines,
  privacyOwnerRoutinesAfter0134,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
  privacyRightsAfter0132,
  privacyRightsAfter0133,
  privacyRightsAfter0134,
  recipientProofAnchor,
  sponsorMailOutcomesAnchor,
} from '../src/release-privacy-owner-pins';
import { readReleaseJournal as readStagingJournal, sha256 } from '../src/release-migration-journal';
import { readReleaseJournal } from '../src/release-runtime-grants-migrations';
import { validatePg17FreshJournal } from '../src/staging-pg17-fresh-release';
import { folder, policy } from './pg/release-migration-journal.fixture';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { MigrationExecutionSql } from '../src/migration-execution-contracts';
import {
  checkReleaseOwnerAnchors,
  checkReleaseOwnerPrefixes,
  observeReleasePublicSchema,
} from '../src/release-foreign-owner-admissions';
import { matchesK1Catalog } from '../src/release-k1-catalog';
import { checkK1OwnerPrefix } from '../src/release-k1-owner-admission';
import {
  k1Anchor,
  k1OfficeIdx,
  k1OfficeRoutines,
  k1PolicyAndPrivilegeShape,
  k1PolicyAndPrivilegeShapeAfterOffice,
  k1PolicyAndPrivilegeShapeAfterPrivacyCopy,
  k1PolicyAndPrivilegeShapeAfterPrivacyRights,
  k1Routines,
} from '../src/release-k1-pins';
import {
  checkOfficeOwnerAnchor,
  checkOfficeOwnerPrefix,
} from '../src/release-office-owner-admission';
import { officeOwnerAnchor, officeOwnerRoutines } from '../src/release-office-owner-pins';
import { wp08OwnerAnchor, wp08OwnerRoutines } from '../src/release-wp08-owner-pins';
const inconsistent = /PUBLIC_FOREIGN_OWNER_LEDGER_INCONSISTENT/u;
const priorOwnerPrefixes = ['wp08', 'k1', 'office'] as const;
const combinedOwnerPrefixes = [...priorOwnerPrefixes, 'privacy'] as const;
const pid = 42;
test('privacy rights admission refuses unexpected roles, fingerprints and later ledgers', async () => {
  const unadmitted = { message: 'PUBLIC_FOREIGN_OWNER_UNADMITTED' };
  const verify = (ledger: number, role_count: number, rights = 'e'.repeat(32)) => {
    const sql = (() =>
      Promise.resolve([{ role_count, rights }])) as unknown as MigrationExecutionSql;
    return verifyPrivacyOwnerRights(sql, ledger);
  };
  await verify(130, 0);
  await assert.rejects(verify(130, 1), unadmitted);
  await assert.rejects(verify(131, 4), unadmitted);
  await assert.rejects(verify(132, 4), unadmitted);
  await verify(133, 4, privacyRightsAfter0132);
  await assert.rejects(verify(133, 3, privacyRightsAfter0132), unadmitted);
  await assert.rejects(verify(133, 4), unadmitted);
  await verify(134, 4, privacyRightsAfter0133);
  await assert.rejects(verify(134, 4), unadmitted);
  await verify(135, 4, privacyRightsAfter0134);
  await assert.rejects(verify(135, 4, privacyRightsAfter0133), unadmitted);
  await verify(136, 4, privacyRightsAfter0134);
  await assert.rejects(verify(136, 4, privacyRightsAfter0133), unadmitted);
  await assert.rejects(verify(136, 3, privacyRightsAfter0134), unadmitted);
  await assert.rejects(verify(137, 4, privacyRightsAfter0134), inconsistent);
});
// Inject the combined catalog row at the SQL seam. Live catalog predicate proofs run in the PG lane.
function observeWith(patch: Readonly<Record<string, unknown>> = {}) {
  const groupFields = combinedOwnerPrefixes.flatMap(prefix => [
    [`${prefix}_identity_count`, 1],
    [`${prefix}_foreign_count`, 1],
    ...['ownership', 'role', 'definition', 'acl'].map(flag => [
      `${prefix}_${flag}_rejected`,
      false,
    ]),
  ]);
  const row = {
    ...Object.fromEntries(groupFields),
    pid,
    public_count: 1,
    owner_ok: true,
    acl_ok: true,
    foreign_nonroutine_count: 0,
    foreign_routine_count: 4,
    collision_count: 0,
    identity_count: 0,
    ownership_rejected: false,
    role_rejected: false,
    definition_rejected: false,
    privacy_map_revision: 0,
    ...patch,
  };
  const sql = (() => Promise.resolve([row])) as unknown as MigrationExecutionSql;
  return observeReleasePublicSchema(sql, pid);
}
test('combined catalog admission preserves each legacy refusal', async t => {
  assert.deepEqual(await observeWith(), {
    wp12: 0,
    wp08: 1,
    k1: 1,
    office: 1,
    privacy: 1,
    privacyMapRevision: 0,
  });
  assert.equal((await observeWith({ privacy_map_revision: 133 })).privacyMapRevision, 133);
  await assert.rejects(observeWith({ privacy_map_revision: null }), {
    message: 'MIGRATION_EXECUTION_PUBLIC_SCHEMA_REJECTED',
  });
  for (const prefix of priorOwnerPrefixes) {
    await t.test(prefix, async () => {
      const refusals = [
        ['ownership_rejected', true, 'PUBLIC_FOREIGN_OWNER_UNADMITTED'],
        ['role_rejected', true, 'PUBLIC_FOREIGN_OWNER_ROLE_POSTURE'],
        ['definition_rejected', true, 'PUBLIC_FOREIGN_OWNER_DEFINITION_MISMATCH'],
        ['acl_rejected', true, 'PUBLIC_FOREIGN_OWNER_UNADMITTED'],
        ['identity_count', '1', 'MIGRATION_EXECUTION_PUBLIC_SCHEMA_REJECTED'],
        ['foreign_count', 2, 'MIGRATION_EXECUTION_PUBLIC_SCHEMA_REJECTED'],
        ['foreign_count', 0, 'PUBLIC_FOREIGN_OWNER_UNADMITTED'],
      ] as const;
      for (const [field, value, message] of refusals) {
        await assert.rejects(observeWith({ [`${prefix}_${field}`]: value }), { message });
      }
    });
  }
});
test('release admission still refuses legacy journal anchor and prefix drift', () => {
  const { entries } = readReleaseJournal(folder, policy, {
    candidateRoot: folder,
    policyRoot: folder,
  });
  const identities = {
    wp12: 7,
    wp08: wp08OwnerRoutines.length,
    k1: k1Routines.length + k1OfficeRoutines.length,
    office: officeOwnerRoutines.length,
    privacy: privacyOwnerRoutinesAfter0134.length,
    privacyMapRevision: 134,
  };
  assert.equal(entries.length, 136);
  for (const count of [135, 136]) {
    assert.doesNotThrow(() => checkReleaseOwnerAnchors(entries.slice(0, count)));
    assert.doesNotThrow(() => checkReleaseOwnerPrefixes(identities, count));
    assert.throws(
      () => checkReleaseOwnerPrefixes({ ...identities, privacyMapRevision: 135 }, count),
      inconsistent
    );
  }
  assert.throws(() => checkReleaseOwnerPrefixes(identities, 137), inconsistent);
  for (const anchor of [
    wp08OwnerAnchor,
    k1Anchor,
    officeOwnerAnchor,
    deliveryOutcomesAnchor,
    privacyCopyAnchor,
    sponsorMailOutcomesAnchor,
  ]) {
    const divergent = entries.map(entry =>
      entry.idx === anchor.idx ? { ...entry, when: entry.when + 1 } : entry
    );
    assert.throws(() => checkReleaseOwnerAnchors(divergent), inconsistent);
  }
  for (const patch of [{ idx: 134 }, { tag: '0135_not_sponsor_mail' }, { hash: '0'.repeat(64) }])
    assert.throws(
      () => checkReleaseOwnerAnchors(entries.with(-1, { ...sponsorMailOutcomesAnchor, ...patch })),
      inconsistent
    );
  for (const prefix of ['wp08', 'office'] as const) {
    const divergent = { ...identities, [prefix]: identities[prefix] - 1 };
    assert.throws(() => checkReleaseOwnerPrefixes(divergent, entries.length), inconsistent);
  }
  // The release ledger delegates this group's count to the K1 verifier.
  assert.doesNotThrow(() => checkK1OwnerPrefix(identities.k1, entries.length));
  assert.throws(() => checkK1OwnerPrefix(identities.k1 - 1, entries.length), inconsistent);
});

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

test('privacy admission requires exact journal anchors, identities and the recipient classifier version', () => {
  const { entries } = readReleaseJournal(folder, policy, {
    candidateRoot: folder,
    policyRoot: folder,
  });
  assert.doesNotThrow(() => checkPrivacyOwnerAnchors(entries));
  assert.equal(new Set(privacyOwnerRoutines.map(pin => pin.signature)).size, 15);
  assert.doesNotThrow(() => checkPrivacyOwnerPrefix(0, privacyRequestsAnchor.idx, 0));
  for (const anchor of [
    privacyRequestsAnchor,
    privacyReadRightsAnchor,
    recipientProofAnchor,
    deliveryOutcomesAnchor,
  ]) {
    const divergent = entries.map(entry =>
      entry.idx === anchor.idx ? { ...entry, when: entry.when + 1 } : entry
    );
    assert.throws(() => checkPrivacyOwnerAnchors(divergent), /LEDGER_INCONSISTENT/u);
    const revision = anchor.idx < recipientProofAnchor.idx ? 0 : anchor.idx;
    assert.throws(
      () => checkPrivacyOwnerPrefix(13, anchor.idx + 1, revision),
      /LEDGER_INCONSISTENT/u
    );
    assert.doesNotThrow(() => checkPrivacyOwnerPrefix(15, anchor.idx + 1, revision));
    assert.throws(
      () => checkPrivacyOwnerPrefix(15, anchor.idx + 1, revision === 0 ? 132 : 0),
      /LEDGER_INCONSISTENT/u
    );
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
    const afterPrivacyRights = {
      ...catalog,
      policies: k1PolicyAndPrivilegeShapeAfterPrivacyRights.policies[environment],
      privileges: k1PolicyAndPrivilegeShapeAfterPrivacyRights.privileges,
    };
    assert.equal(matchesK1Catalog(afterPrivacyRights, recipientProofAnchor.idx + 1), true);
    assert.equal(matchesK1Catalog(catalog, recipientProofAnchor.idx + 1), false);
    assert.equal(matchesK1Catalog(afterPrivacyRights, deliveryOutcomesAnchor.idx + 1), true);
    assert.equal(matchesK1Catalog(afterPrivacyRights, deliveryOutcomesAnchor.idx + 2), false);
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
    assert.equal(matchesK1Catalog(afterPrivacyCopy, 137), false);
  }
});

test('the fresh-release journal passes the pinned preflight without connecting', () => {
  const journal = readStagingJournal(folder, policy, { candidateRoot: folder, policyRoot: folder });
  assert.doesNotThrow(() => validatePg17FreshJournal(journal));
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
