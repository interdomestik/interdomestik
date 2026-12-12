import test from 'node:test';
import { overlap } from './pool-proof.fixture';
import { runStatusProof } from './wp11-claim-status-rls.test-support';
overlap('wp11-claim-status-rls', 4);
test(
  'WP-11 status writes serialize and preserve scoped effects under the restricted role',
  { timeout: 30_000 },
  t => runStatusProof(t, 'race')
);
