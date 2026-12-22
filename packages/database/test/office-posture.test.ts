import assert from 'node:assert/strict';
import test from 'node:test';

import { officePostureProfile, readOfficePosture } from './office-pool.fixture';

const capability = 'interdomestik_office_call';

// A partial provider pair, an unlisted server major and an unread cluster select no profile.
for (const cluster of [null, undefined, '', '17', '18/stock', '17/partial', '15/supabaseShaped']) {
  test(`the office login stays closed on cluster ${String(cluster) || 'unnamed'}`, async () => {
    assert.equal(officePostureProfile(cluster, capability), undefined);
    const queries: string[] = [];
    const posture = await readOfficePosture(text => {
      queries.push(text);
      return Promise.resolve([{ cluster }]);
    }, capability);
    assert.equal(posture, undefined);
    assert.equal(queries.length, 1, 'no predicate runs without its one selected profile');
  });
}
