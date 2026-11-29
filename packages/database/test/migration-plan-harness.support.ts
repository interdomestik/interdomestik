import assert from 'node:assert/strict';
import postgres from 'postgres';

import { startAdminFixture } from './admin-connection-preflight.support';
import { authenticCorpus } from './migration-callback.support';
import { frozenMigrationModules } from './migration-frozen-corpus.support';

export async function startFrozenMigrationPlanHarness() {
  const modules = await frozenMigrationModules();
  const plan = await modules.callback.buildCanonicalMigrationCallbackPlan(await authenticCorpus());
  assert.equal(plan.ok, true);
  const capability = plan.capability;
  const { readMigrationCallbackPlanState } = modules.callbackCapability;
  const state = readMigrationCallbackPlanState(capability);
  assert.ok(state);
  const fixture = await startAdminFixture();
  const setup = postgres(fixture.ownerEnv.DATABASE_URL, { max: 1, onnotice: () => {} });
  return { modules, capability, state, fixture, setup };
}
