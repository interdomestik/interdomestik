import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { proveRegistrationRefusals } from './office-registration-refusals.fixture';
import { scratchServerMissing } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

test('registration commands give one refusal and never run a temporary type', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await proveRegistrationRefusals(t, migrations);
});
