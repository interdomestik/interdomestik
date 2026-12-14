import test from 'node:test';

import { runStatusProof } from './wp11-claim-status-rls.test-support';

test(
  'WP-11 status writes serialize and preserve scoped effects under the restricted role',
  { timeout: 30_000 },
  t => runStatusProof(t, 'serial')
);
