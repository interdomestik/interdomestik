import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { wp08OwnerAnchor, wp08OwnerRole, wp08OwnerRoutines } from '../src/release-wp08-owner-pins';

test('WP-08 release owner pins preserve the approved serialized values', () => {
  const serialized = JSON.stringify([wp08OwnerAnchor, wp08OwnerRole, wp08OwnerRoutines]);
  assert.equal(
    createHash('sha256').update(serialized).digest('hex'),
    '333f85fa05362531218abf54f1c4352902b99f87138e86426e763266c15b8b65'
  );
});
