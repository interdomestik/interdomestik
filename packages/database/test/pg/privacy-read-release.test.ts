import assert from 'node:assert/strict';
import test from 'node:test';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { queryK1PolicyAndPrivilegeShape } from '../../src/release-k1-catalog';
import {
  checkReleaseOwnerPrefixes,
  observeReleasePublicSchema,
} from '../../src/release-foreign-owner-admissions';
import {
  queryPrivacyRights,
  verifyPrivacyOwnerRights,
} from '../../src/release-privacy-owner-admission';
import {
  deliveryOutcomesAnchor,
  leadPaymentSaleAnchor,
  privacyCopyAnchor,
  recipientProofAnchor,
} from '../../src/release-privacy-owner-pins';
import { inReleaseTransaction, verifiedReleaseLedger } from '../../src/release-journal-ledger';
import { migrateJournalThrough } from '../journal-prefix.support';
import { officeShapes, withReleaseCatalogShape } from './office-posture-cluster.fixture';
import {
  copyCatalog,
  proveCopyCatalog,
  proveInsertOnlyMapInstall,
} from './privacy-copy-catalog.proof';
import { provePrivacyRightsReentry } from './privacy-read-release.proof';
import { releasePhaseDatabaseUrl } from './release-migration-fixture';
import { folder } from './release-migration-journal.fixture';
import { scratchServerMissing, type ScratchClient } from './scratch-database';

const requestedMajor = process.env.PRIVACY_RIGHTS_PG_MAJOR ?? '17';
const major = requestedMajor === '16' ? 16 : 17;

async function verifyLaterPrivacyRights(admin: ScratchClient, shape: string, filled: boolean) {
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  for (const anchor of [recipientProofAnchor, deliveryOutcomesAnchor]) {
    await migrateJournalThrough(admin, folder, anchor.tag);
    const count = anchor.idx + 1;
    if (anchor === deliveryOutcomesAnchor && major === 17 && shape === 'stock' && !filled) {
      await proveInsertOnlyMapInstall(admin);
    }
    const reserved = await admin.reserve();
    try {
      if (anchor === deliveryOutcomesAnchor) {
        await inReleaseTransaction(reserved, async tx => {
          await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
          const [observed] = await queryPrivacyRights(tx);
          assert.match(observed.rights, /^[0-9a-f]{32}$/u);
          console.log(
            `MEASURED privacy rights ${major} ${shape} ${filled} ${count} ${observed.rights}`
          );
        });
      }
      await inReleaseTransaction(reserved, async tx => {
        await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
        const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`;
        const identities = await observeReleasePublicSchema(tx, pid);
        const ledger = await verifiedReleaseLedger(tx, migrations);
        assert.equal(ledger.length, count);
        checkReleaseOwnerPrefixes(identities, ledger.length);
        await verifyPrivacyOwnerRights(tx, ledger.length);
      });
    } finally {
      reserved.release();
    }
  }
}

/** 0136 adds one read right of the privacy owner and changes nothing else in its catalogue. */
async function proveLeadPaymentSaleRight(
  admin: ScratchClient,
  shape: string,
  before: Awaited<ReturnType<typeof copyCatalog>>
) {
  await migrateJournalThrough(admin, folder, leadPaymentSaleAnchor.tag);
  const after = await copyCatalog(admin);
  const added = after.grants.filter(
    ({ tab, col }) => tab === 'lead_payment_attempts' && col === 'sale_id'
  );
  assert.deepEqual(added, [
    {
      role: 'interdomestik_privacy_owner',
      tab: 'lead_payment_attempts',
      col: 'sale_id',
      privilege: 'SELECT',
      grantable: false,
    },
  ]);
  assert.deepEqual({ ...after, grants: after.grants.filter(row => !added.includes(row)) }, before);
  const reserved = await admin.reserve();
  try {
    await inReleaseTransaction(reserved, async tx => {
      await tx`set local search_path = pg_catalog, pg_temp`;
      const [observed] = await queryPrivacyRights(tx);
      console.log(`MEASURED privacy rights PG17 ${shape} 137 ${observed.rights}`);
      const k1 = await queryK1PolicyAndPrivilegeShape(tx);
      console.log(`MEASURED K1 catalogue PG17 ${shape} 137 ${JSON.stringify(k1)}`);
    });
  } finally {
    reserved.release();
  }
}

for (const shape of officeShapes) {
  if (major !== 17) break;
  test(`PG17 ${shape} 0134 fresh and 0133 upgrade have the approved privacy catalogue`, async t => {
    const url = releasePhaseDatabaseUrl();
    const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY', url ?? '');
    if (missing) return t.skip(missing);
    assert.equal(process.env.RELEASE_PHASE_DISPOSABLE_CLUSTER, '1');
    const migrations = readMigrationFiles({ migrationsFolder: folder });
    assert.ok(migrations[134], '0134 is journaled');

    let fresh: Awaited<ReturnType<typeof copyCatalog>> | undefined;
    await withReleaseCatalogShape(url, 17, shape, async admin => {
      await migrateJournalThrough(admin, folder, privacyCopyAnchor.tag);
      fresh = await copyCatalog(admin);
    });
    assert.ok(fresh, 'The fresh installation was inspected');
    await withReleaseCatalogShape(url, 17, shape, async upgrade => {
      await migrateJournalThrough(upgrade, folder, deliveryOutcomesAnchor.tag);
      const before = await copyCatalog(upgrade);
      await migrateJournalThrough(upgrade, folder, privacyCopyAnchor.tag);
      const after = await copyCatalog(upgrade);
      proveCopyCatalog(before, after);
      assert.deepEqual(fresh, after);
      const reserved = await upgrade.reserve();
      try {
        await inReleaseTransaction(reserved, async tx => {
          await tx`set local search_path = pg_catalog, pg_temp`;
          const [observed] = await queryPrivacyRights(tx);
          console.log(`MEASURED privacy rights PG17 ${shape} 135 ${observed.rights}`);
          const k1 = await queryK1PolicyAndPrivilegeShape(tx);
          console.log(`MEASURED K1 catalogue PG17 ${shape} 135 ${JSON.stringify(k1)}`);
          const definitions = await tx<{ signature: string; definition: string }[]>`
            select p.oid::regprocedure::text as signature, md5(pg_get_functiondef(p.oid)) as definition
            from pg_proc p where pronamespace = 'public'::regnamespace and proname in
              ('privacy_approve', 'privacy_export', 'privacy_record_role_check', 'privacy_use_role_check',
               'privacy_scope', 'privacy_entry_failure', 'privacy_map_gaps') order by 1`;
          console.log(
            `MEASURED privacy definitions PG17 ${shape} 135 ${JSON.stringify([...definitions])}`
          );
        });
      } finally {
        reserved.release();
      }
      await proveLeadPaymentSaleRight(upgrade, shape, after);
    });
  });
}

for (const shape of officeShapes) {
  for (const filled of [false, true]) {
    test(`PG${major} ${shape} admits only the pinned privacy rights (filled=${filled})`, async t => {
      assert.equal(requestedMajor, String(major), 'only PostgreSQL 16 and 17 are proven');
      const url = releasePhaseDatabaseUrl();
      const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY', url ?? '');
      if (missing) return t.skip(missing);
      assert.equal(process.env.RELEASE_PHASE_DISPOSABLE_CLUSTER, '1');
      await withReleaseCatalogShape(url, major, shape, async admin => {
        await provePrivacyRightsReentry(admin, folder, major, shape, filled);
        await verifyLaterPrivacyRights(admin, shape, filled);
      });
    });
  }
}
