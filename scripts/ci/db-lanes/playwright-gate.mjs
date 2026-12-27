import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { inLane, readLanes } from '../screen-contract/registry-lanes.mjs';

// These journeys run in the KS project. The sponsored-leave test explicitly
// skips other projects, so membership in the MK selection alone cannot cover it.
const reviewed = new Set([
  'apps/web/e2e/gate/acq3b-member-leave.spec.ts',
  'apps/web/e2e/gate/office-commissions.spec.ts',
  'apps/web/e2e/gate/office-dialogs.spec.ts',
  'apps/web/e2e/gate/office-recovery.spec.ts',
  'apps/web/e2e/gate/premium-free-start-recovery-states.spec.ts',
  'apps/web/e2e/gate/verification.spec.ts',
]);

export function selectsKsGate(workflow, runner) {
  const event = workflow.on?.pull_request;
  const job = workflow.jobs?.['e2e-runner'];
  const steps = job?.steps?.filter(step => step.name === 'Run PR E2E Gate') ?? [];
  const [gate] = steps;
  const matrix = job?.strategy?.matrix;
  return (
    event?.branches?.includes('**') &&
    !event.paths &&
    !event['paths-ignore'] &&
    event.types?.includes('synchronize') &&
    !workflow.defaults &&
    !job?.defaults &&
    !job?.['continue-on-error'] &&
    job?.if === "needs.e2e-preflight.outputs.run_broad == 'true'" &&
    matrix?.include?.some(
      row => row.lane === 'gate-ks-sq' && row.kind === 'gate' && row.script_lane === 'pr-ks'
    ) &&
    !matrix.exclude &&
    steps.length === 1 &&
    !gate['continue-on-error'] &&
    !gate.shell &&
    !gate['working-directory'] &&
    gate.if === "matrix.kind == 'gate'" &&
    gate.env?.E2E_LANE === '${{ matrix.script_lane }}' &&
    gate.run === 'node scripts/run-e2e-lane.mjs "$E2E_LANE"' &&
    runner.includes("const ksSq = '--project=gate-ks-sq';") &&
    runner.includes("'pr-ks': gateLane([ksSq], true)") &&
    runner.includes("const gatePaths = ['e2e/gate', 'e2e/security'];") &&
    runner.includes('playwrightArgs: [...gatePaths, ...runnerArgs, ...projects]')
  );
}

export function playwrightGateFiles(root, candidates) {
  const specs = candidates.filter(file => reviewed.has(file));
  if (!specs.length) return [];
  const read = file => readFileSync(join(root, file), 'utf8');
  const workflow = yaml.load(read('.github/workflows/e2e-pr.yml'));
  if (!selectsKsGate(workflow, read('scripts/run-e2e-lane.mjs'))) return [];
  const lanes = readLanes(root);
  return specs.filter(file => inLane(lanes, file));
}
