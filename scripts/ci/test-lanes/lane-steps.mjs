import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import {
  knownEnvironment,
  knownEvent,
  knownOutput,
  knownStep,
  oneLine,
  onlyKeys,
  refuse,
  stepsReadBy,
  UNLESS_CANCELLED,
} from './known-forms.mjs';

const BROAD = "needs.validation-surface.outputs.run_broad == 'true'";
const MAIN = "github.ref == 'refs/heads/main'";
const DATABASE_JOB = [
  "!cancelled() && ( (github.event_name == 'pull_request' && needs.advisory-validation-surface.result == 'success' &&",
  "needs.advisory-validation-surface.outputs.run_broad == 'true') ||",
  "((github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&",
  "github.repository == 'interdomestik/interdomestik' && github.ref == 'refs/heads/main'))",
].join(' ');

const everyShard = matrix => isDeepStrictEqual(matrix, { shardIndex: [1, 2, 3], shardTotal: [3] });
const gateAndSmoke = ({ include = [], ...other } = {}) =>
  !Object.keys(other).length &&
  [
    ['gate', 'pr-ks'],
    ['smoke', 'pr-smoke'],
  ].every(([kind, lane]) => include.some(row => row.kind === kind && row.script_lane === lane));

/**
 * The jobs that carry a lane, with the only condition, prerequisites and matrix under which each is
 * known to run. A workflow that says anything else gives no credit until it is reviewed here.
 */
const JOBS = {
  'ci.yml': {
    'validation-surface': {},
    unit: { if: BROAD, needs: ['validation-surface'] },
    'e2e-gate': { if: BROAD, needs: ['validation-surface'] },
  },
  'ci-pg17-staging.yml': {
    qualify: {
      if: `github.event_name == 'pull_request' || (github.event_name == 'schedule' && ${MAIN})`,
    },
  },
  'contracts-nightly.yml': { contracts: { if: MAIN } },
  'database-lanes.yml': {
    'advisory-validation-surface': { if: "github.event_name == 'pull_request'" },
    'database-lanes-advisory': {
      if: DATABASE_JOB,
      needs: ['advisory-validation-surface'],
      advisory: true,
    },
  },
  'e2e-nightly.yml': { e2e: { matrix: everyShard } },
  'e2e-pr.yml': {
    'e2e-preflight': {},
    'e2e-runner': {
      if: "needs.e2e-preflight.outputs.run_broad == 'true'",
      needs: ['e2e-preflight'],
      matrix: gateAndSmoke,
    },
  },
  'test-lanes.yml': {
    membership: {},
    tools: { if: `github.event_name != 'pull_request' && ${MAIN}` },
  },
};

const step = (file, event, job, name, condition) => ({ file, event, job, name, condition });
/**
 * The step of each lane, with the only condition under which it is known to run. Where a pull request
 * starts the workflow only for some paths, the nightly run is the one that counts.
 */
export const LANE_STEPS = {
  coverage: step(
    'ci.yml',
    'pull_request',
    'unit',
    'Coverage Gate',
    // On main the coverage of the same tree, proven by its pull request, can stand in.
    "steps.main_coverage_reuse.outcome != 'success' || steps.main_coverage_reuse.outputs.reuse != 'true'"
  ),
  releaseGate: step('ci.yml', 'pull_request', 'unit', 'Release Gate Unit Tests'),
  // The journal parity is the last command of the step that prepares the database.
  journalParity: step('ci.yml', 'pull_request', 'e2e-gate', 'Prepare E2E Database'),
  rls: step('ci.yml', 'pull_request', 'e2e-gate', 'RLS Integration Test'),
  pg17: step(
    'ci-pg17-staging.yml',
    'schedule',
    'qualify',
    'Prove staging fresh release on disposable PG17.12'
  ),
  contracts: step('contracts-nightly.yml', 'schedule', 'contracts', 'Run full contract suite'),
  databaseContracts: step(
    'database-lanes.yml',
    'schedule',
    'database-lanes-advisory',
    'Check database inventory contract'
  ),
  databasePg: step(
    'database-lanes.yml',
    'schedule',
    'database-lanes-advisory',
    'Run advisory PG database tests',
    UNLESS_CANCELLED
  ),
  databaseUnit: step(
    'database-lanes.yml',
    'schedule',
    'database-lanes-advisory',
    'Report database selection and run unit tests',
    UNLESS_CANCELLED
  ),
  guards: step('e2e-pr.yml', 'pull_request', 'e2e-runner', 'Strict Rule Guards (golden/gate)'),
  gate: step(
    'e2e-pr.yml',
    'pull_request',
    'e2e-runner',
    'Run PR E2E Gate',
    "matrix.kind == 'gate'"
  ),
  smoke: step(
    'e2e-pr.yml',
    'pull_request',
    'e2e-runner',
    'Run PR Smoke E2E',
    "matrix.kind == 'smoke'"
  ),
  strict: step(
    'e2e-nightly.yml',
    'schedule',
    'e2e',
    'E2E Subscription Lifecycle (KS+MK)',
    'matrix.shardIndex == 1'
  ),
  browser: step('e2e-nightly.yml', 'schedule', 'e2e', 'E2E Phase 5 Deterministic Batch'),
  oneDoor: step(
    'e2e-nightly.yml',
    'schedule',
    'e2e',
    'E2E Smoke',
    '${{ !cancelled() && matrix.shardIndex == 1 }}'
  ),
  laneContracts: step(
    'test-lanes.yml',
    'schedule',
    'membership',
    'Every test file has a lane or a reason'
  ),
  tools: step('test-lanes.yml', 'schedule', 'tools', 'Repository tool tests'),
  nodeGuard: step('test-lanes.yml', 'schedule', 'tools', 'Node guard', UNLESS_CANCELLED),
  helpers: step('test-lanes.yml', 'schedule', 'tools', 'Browser helper units', UNLESS_CANCELLED),
};

const WORKFLOW_KEYS = ['name', 'on', 'concurrency', 'permissions', 'env', 'jobs'];
const JOB_KEYS = [
  ...['name', 'needs', 'if', 'runs-on', 'permissions', 'outputs', 'env', 'services', 'steps'],
  ...['strategy', 'timeout-minutes', 'continue-on-error'],
];
const isLane = (file, job, { name }) =>
  Object.values(LANE_STEPS).some(
    lane => lane.file === file && lane.job === job && lane.name === name
  );

/** Refuses a job, or a job that it needs, unless everything up to the end of `steps` is known. */
function knownJob(read, { file, jobs }, name, stepsOf = job => job.steps) {
  const place = `${file}, job ${name}`;
  const job = jobs?.[name];
  const accepted = JOBS[file][name];
  if (!job || !accepted) refuse(place, 'it is missing or not reviewed');
  onlyKeys(job, JOB_KEYS, place);
  knownEnvironment(job.env, place);
  if (oneLine(job.if) !== accepted.if) refuse(place, `condition ${oneLine(job.if)}`);
  if (!/^ubuntu-(?:latest|\d\d\.04)$/u.test(job['runs-on'])) refuse(place, 'runs-on');
  // GitHub's own limit is six hours.
  const minutes = job['timeout-minutes'] ?? 360;
  if (!Number.isInteger(minutes) || minutes < 10) refuse(place, 'timeout-minutes');
  if (job['continue-on-error'] && !accepted.advisory) refuse(place, 'it may fail');
  onlyKeys(job.strategy, ['matrix', 'fail-fast', 'max-parallel'], `${place}, strategy`);
  if (accepted.matrix ? !accepted.matrix(job.strategy?.matrix) : job.strategy)
    refuse(place, 'its matrix');
  const needs = [job.needs ?? []].flat();
  if (!isDeepStrictEqual(needs, accepted.needs ?? [])) refuse(place, `it needs ${needs}`);
  for (const needed of needs) knownJob(read, { file, jobs }, needed);
  for (const [, from, output] of (accepted.if ?? '').matchAll(
    /\bneeds\.([\w-]+)\.outputs\.([\w-]+)/gu
  )) {
    const { outputs, steps } = jobs[from];
    knownOutput(outputs?.[output], steps, `${file}, job ${from}, output ${output}`, read);
  }
  if (!Array.isArray(job.steps)) refuse(place, 'it has no steps');
  stepsOf(job).forEach((step, index) => {
    // Another lane's step is judged as that lane.
    if (!isLane(file, name, step))
      knownStep(step, `${place}, step ${step?.name ?? index + 1}`, read);
  });
}

/** The command that a lane's step surely runs; an error when the workflow leaves any doubt. */
export function laneCommand(read, lane) {
  const { file, event, job, name, condition } = LANE_STEPS[lane];
  const { on, ...workflow } = yaml.load(read(`.github/workflows/${file}`));
  onlyKeys(workflow, WORKFLOW_KEYS, file);
  knownEnvironment(workflow.env, file);
  knownEvent({ ...workflow, on }, event, file);

  const place = `${file}, job ${job}, step ${name}`;
  const steps = workflow.jobs?.[job]?.steps ?? [];
  const found = steps.filter(step => step?.name === name);
  if (found.length !== 1) refuse(place, `it stands there ${found.length} times`);
  const [step] = found;
  const before = steps.slice(0, steps.indexOf(step));
  knownJob(read, { file, jobs: workflow.jobs }, job, () => before);

  onlyKeys(step, ['name', 'id', 'if', 'env', 'run'], place);
  knownEnvironment(step.env, place);
  if (oneLine(step.if) !== condition) refuse(place, `condition ${oneLine(step.if)}`);
  for (const [, id] of stepsReadBy(step))
    if (!before.some(earlier => earlier.id === id)) refuse(place, `there is no step ${id} before`);
  if (typeof step.run !== 'string' || !step.run.trim()) refuse(place, 'it has no command');
  return step.run.trim();
}
