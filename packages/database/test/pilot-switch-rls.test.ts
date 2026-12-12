import test from 'node:test';

import { runPilotSwitchProof } from './pilot-switch-rls.test-support';

test('pilot switches and audit writes obey restricted tenant authority', { timeout: 30_000 }, t =>
  runPilotSwitchProof(t, 'serial')
);
