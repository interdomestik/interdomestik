import test from 'node:test';

import { officeShapes, proveOfficePostureShape } from './office-posture-cluster.fixture';

// Run explicitly against a disposable PG16 cluster; it never enters the PG17.12 scratch or pool
// checks. A missing database, another server major or an unproven cell fails this entry.
for (const shape of officeShapes) {
  test(`PG16 ${shape}: both office logins match their reviewed access exactly`, () =>
    proveOfficePostureShape(16, shape));
}
