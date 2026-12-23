import test from 'node:test';

import { officeShapes, proveOfficePostureShape } from './office-posture-cluster.fixture';
import { scratchServerMissing } from './scratch-database';

for (const shape of officeShapes) {
  test(`PG17.12 ${shape}: both office logins match their reviewed access exactly`, async t => {
    const missing = scratchServerMissing('REQUIRE_JOURNAL_SCHEMA_PARITY');
    if (missing) return t.skip(missing);
    await proveOfficePostureShape(17, shape);
  });
}
