import yaml from 'js-yaml';

const step = (file, job, ...names) => ({ file, job, names });
export const LANE_STEPS = {
  coverage: step('ci.yml', 'unit', 'Coverage Gate'),
  releaseGate: step('ci.yml', 'unit', 'Release Gate Unit Tests'),
  journalParity: step('ci.yml', 'e2e-gate', 'Prepare E2E Database'),
  rls: step('ci.yml', 'e2e-gate', 'RLS Integration Test'),
  pg17: step('ci-pg17-staging.yml', 'qualify', 'Prove staging fresh release on disposable PG17.12'),
  contracts: step('contracts-nightly.yml', 'contracts', 'Run full contract suite'),
  databaseContracts: step(
    'database-lanes.yml',
    'database-lanes-advisory',
    'Check database inventory contract'
  ),
  databasePg: step(
    'database-lanes.yml',
    'database-lanes-advisory',
    'Run advisory PG database tests'
  ),
  databaseUnit: step(
    'database-lanes.yml',
    'database-lanes-advisory',
    'Report database selection and run unit tests'
  ),
  guards: step('e2e-pr.yml', 'e2e-runner', 'Strict Rule Guards (golden/gate)'),
  gate: step('e2e-pr.yml', 'e2e-runner', 'Run PR E2E Gate'),
  smoke: step('e2e-pr.yml', 'e2e-runner', 'Run PR Smoke E2E'),
  strict: step('e2e-nightly.yml', 'e2e', 'E2E Subscription Lifecycle (KS+MK)'),
  browser: step('e2e-nightly.yml', 'e2e', 'E2E Phase 5 Deterministic Batch'),
  oneDoor: step('e2e-nightly.yml', 'e2e', 'E2E Smoke', 'E2E Smoke IDA'),
  laneContracts: step('test-lanes.yml', 'membership', 'Every test file has a lane or a reason'),
  tools: step('test-lanes.yml', 'tools', 'Repository tool tests'),
  nodeGuard: step('test-lanes.yml', 'tools', 'Node guard'),
  helpers: step('test-lanes.yml', 'tools', 'Browser helper units'),
};

export function readLaneRuns(read, lane) {
  const { file, job, names } = LANE_STEPS[lane];
  const path = `.github/workflows/${file}`;
  const steps = yaml.load(read(path))?.jobs?.[job]?.steps ?? [];
  return names.map(name => {
    const found = steps.filter(step => step?.name === name);
    if (found.length !== 1 || typeof found[0].run !== 'string' || !found[0].run.trim())
      throw new Error(`${path}, ${lane}: expected exactly one runnable "${name}" in ${job}`);
    return found[0].run.trim();
  });
}
