// @vitest-environment node
import { describe } from 'vitest';
import { registerPilotRoleMatrix } from './pilot-role-matrix.proof';

// The staff-detail RLS runner provides the isolated owner and restricted database connections.
describe.skipIf(process.env.S8_STAFF_DETAIL_DB_PROOF !== '1')(
  'pilot role matrix under the restricted role (MK)',
  () => registerPilotRoleMatrix('mk')
);
