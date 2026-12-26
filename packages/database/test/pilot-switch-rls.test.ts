import test from 'node:test';

import './pilot-opening-checks.proof';
import './pilot-period-eligibility.proof';
import { runPilotSwitchProof } from './pilot-switch-rls.test-support';

test('pilot switches and audit writes obey restricted tenant authority', { timeout: 30_000 }, t =>
  runPilotSwitchProof(t, 'serial')
);
