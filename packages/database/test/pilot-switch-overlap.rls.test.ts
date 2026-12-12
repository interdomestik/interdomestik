import test from 'node:test';
import { overlap } from './pool-proof.fixture';
import { runPilotSwitchProof } from './pilot-switch-rls.test-support';
overlap('pilot-switch-rls', 2);
test('pilot switches and audit writes obey restricted tenant authority', { timeout: 30_000 }, t =>
  runPilotSwitchProof(t, 'race')
);
