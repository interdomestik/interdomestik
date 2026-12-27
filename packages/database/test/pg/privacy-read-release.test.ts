import assert from 'node:assert/strict';
import test from 'node:test';
import { officeShapes, withReleaseCatalogShape } from './office-posture-cluster.fixture';
import { provePrivacyRightsReentry } from './privacy-read-release.proof';
import { releasePhaseDatabaseUrl } from './release-migration-fixture';
import { folder } from './release-migration-journal.fixture';
import { scratchServerMissing } from './scratch-database';

const requestedMajor = process.env.PRIVACY_RIGHTS_PG_MAJOR ?? '17';
const major = requestedMajor === '16' ? 16 : 17;

for (const shape of officeShapes) {
  for (const filled of [false, true]) {
    test(`PG${major} ${shape} admits only the pinned privacy rights (filled=${filled})`, async t => {
      assert.equal(requestedMajor, String(major), 'only PostgreSQL 16 and 17 are proven');
      const url = releasePhaseDatabaseUrl();
      const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY', url ?? '');
      if (missing) return t.skip(missing);
      assert.equal(process.env.RELEASE_PHASE_DISPOSABLE_CLUSTER, '1');
      await withReleaseCatalogShape(url, major, shape, admin =>
        provePrivacyRightsReentry(admin, folder, major, shape, filled)
      );
    });
  }
}
