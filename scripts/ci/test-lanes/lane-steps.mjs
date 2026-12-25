import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';

const BROAD = "needs.validation-surface.outputs.run_broad == 'true'";
const MAIN = "github.ref == 'refs/heads/main'";
const UNLESS_CANCELLED = '${{ !cancelled() }}';
const DATABASE_JOB = [
  "!cancelled() && ( (github.event_name == 'pull_request' && needs.advisory-validation-surface.result == 'success' &&",
  "needs.advisory-validation-surface.outputs.run_broad == 'true') ||",
  "((github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&",
  "github.repository == 'interdomestik/interdomestik' && github.ref == 'refs/heads/main'))",
].join(' ');

const everyShard = matrix => isDeepStrictEqual(matrix, { shardIndex: [1, 2, 3], shardTotal: [3] });
const gateAndSmoke = ({ include = [], exclude } = {}) =>
  !exclude &&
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
/** The step of each lane, with the only condition under which it is known to run. */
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
  contracts: step('contracts-nightly.yml', 'schedule', 'contracts', 'Run full contract suite'),
  databaseContracts: step(
    'database-lanes.yml',
    'pull_request',
    'database-lanes-advisory',
    'Check database inventory contract'
  ),
  databasePg: step(
    'database-lanes.yml',
    'pull_request',
    'database-lanes-advisory',
    'Run advisory PG database tests',
    UNLESS_CANCELLED
  ),
  databaseUnit: step(
    'database-lanes.yml',
    'pull_request',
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
    'pull_request',
    'membership',
    'Every test file has a lane or a reason'
  ),
  tools: step('test-lanes.yml', 'schedule', 'tools', 'Repository tool tests'),
  nodeGuard: step('test-lanes.yml', 'schedule', 'tools', 'Node guard', UNLESS_CANCELLED),
  helpers: step('test-lanes.yml', 'schedule', 'tools', 'Browser helper units', UNLESS_CANCELLED),
};

const oneLine = condition =>
  typeof condition === 'string' ? condition.replace(/\s+/gu, ' ').trim() : condition;

const started = (events, event) =>
  event === 'schedule'
    ? Array.isArray(events?.schedule) && events.schedule.some(({ cron }) => cron)
    : Boolean(events && Object.hasOwn(events, event));

/** Why a job is not known to run, or undefined when it is. */
function jobDoubt(jobs, known, name) {
  const job = jobs?.[name];
  const accepted = known[name];
  if (!job || !accepted) return `job ${name} is missing or not reviewed`;
  if (oneLine(job.if) !== accepted.if) return `condition of job ${name}: ${oneLine(job.if)}`;
  const needs = [job.needs ?? []].flat();
  if (!isDeepStrictEqual(needs, accepted.needs ?? [])) return `prerequisites of job ${name}`;
  if (accepted.matrix ? !accepted.matrix(job.strategy?.matrix) : job.strategy)
    return `matrix of job ${name}`;
  if (job.defaults || (job['continue-on-error'] && !accepted.advisory))
    return `settings of job ${name}`;
  return needs.map(needed => jobDoubt(jobs, known, needed)).find(Boolean);
}

/** The command that a lane's step surely runs; an error when the workflow leaves any doubt. */
export function laneCommand(read, lane) {
  const { file, event, job, name, condition } = LANE_STEPS[lane];
  const refuse = why => {
    throw new Error(`${file}, step "${name}" is not known to run: ${why}`);
  };
  const workflow = yaml.load(read(`.github/workflows/${file}`));
  if (!started(workflow?.on, event)) refuse(`no ${event} event`);
  if (workflow.defaults) refuse('defaults of the workflow');
  const doubt = jobDoubt(workflow.jobs, JOBS[file], job);
  if (doubt) refuse(doubt);
  const found = (workflow.jobs[job].steps ?? []).filter(candidate => candidate.name === name);
  if (found.length !== 1) refuse(`found ${found.length} times`);
  const [only] = found;
  if (oneLine(only.if) !== condition) refuse(`condition ${oneLine(only.if)}`);
  for (const setting of ['continue-on-error', 'shell', 'working-directory'])
    if (only[setting]) refuse(setting);
  if (typeof only.run !== 'string' || !only.run.trim()) refuse('no command');
  return only.run.trim();
}
