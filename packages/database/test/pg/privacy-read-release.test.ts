import assert from 'node:assert/strict';
import test from 'node:test';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import {
  checkReleaseOwnerPrefixes,
  observeReleasePublicSchema,
} from '../../src/release-foreign-owner-admissions';
import {
  queryPrivacyRights,
  verifyPrivacyOwnerRights,
} from '../../src/release-privacy-owner-admission';
import { deliveryOutcomesAnchor, recipientProofAnchor } from '../../src/release-privacy-owner-pins';
import { inReleaseTransaction, verifiedReleaseLedger } from '../../src/release-journal-ledger';
import { migrateJournalThrough } from '../journal-prefix.support';
import { officeShapes, withReleaseCatalogShape } from './office-posture-cluster.fixture';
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
