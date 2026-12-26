import { isDeepStrictEqual } from 'node:util';
import yaml from 'js-yaml';
import { ENVIRONMENT, INPUTS } from './known-settings.mjs';

// The forms in which a workflow may lead to a lane. Whatever is not named here is refused with its
// place: a new key, condition, setting or command gives no credit until somebody has read it.
// This judges how a file is wired to a lane, never that a case of it was executed.

export const UNLESS_CANCELLED = '${{ !cancelled() }}';
const ON_LINUX_HOST = "runner.environment == 'github-hosted' && runner.os == 'Linux'";
const MAIN_PUSH = "github.event_name == 'push' && github.ref == 'refs/heads/main'";

export function refuse(place, why) {
  throw new Error(`${place} is not a known way to a lane: ${why}`);
}

export const oneLine = text =>
  typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim() : text;

/** Refuses every key of a mapping that is not named, so that no new setting is overlooked. */
export function onlyKeys(value, known, place) {
  for (const key of Object.keys(value ?? {}))
    if (!known.includes(key)) refuse(place, `"${key}" is not a known setting`);
}

/** Refuses settings that are not exactly those that known-settings.mjs holds for the place. */
function exactly(settings, known, place) {
  const names = new Set([...Object.keys(settings ?? {}), ...Object.keys(known ?? {})]);
  for (const name of names)
    if (settings?.[name] !== known?.[name]) refuse(place, `the value of ${name} is not known`);
}

export const knownEnvironment = (env, place) => exactly(env, ENVIRONMENT[place], place);

/** The event starts the workflow for every change, or every night. */
export function knownEvent(workflow, event, place) {
  const at = `${place}, on.${event}`;
  const start = workflow.on?.[event];
  if (event === 'schedule') {
    const daily = ({ cron, ...rest }) =>
      /^[1-5]?\d (?:1?\d|2[0-3]) \* \* \*$/u.test(cron) && !Object.keys(rest).length;
    if (!Array.isArray(start) || !start.some(daily)) refuse(at, 'no daily time');
    return;
  }
  onlyKeys(start, ['branches', 'types'], at);
  if (!isDeepStrictEqual(start?.branches, ['**'])) refuse(at, 'not every branch');
  const types = ['opened', 'synchronize', 'reopened', 'ready_for_review'];
  if (!Array.isArray(start.types) || !types.every(type => start.types.includes(type)))
    refuse(at, 'not every kind of change');
  if (!String(workflow.concurrency?.group).includes('${{ github.ref }}'))
    refuse(place, 'its concurrency group can cancel another change');
}

const POLICY = 'interdomestik/interdomestik/.github/actions/pr-gate-policy@';
const ADMISSION = 'interdomestik/interdomestik/.github/actions/exact-head-certification@';
const TOOLS = /^(?:actions\/(?:cache|setup-node)|pnpm\/action-setup)@(?:v\d+|[0-9a-f]{40})$/u;
// Actions of this repository at a fixed commit, read there. Nothing in the working tree changes them.
const FIXED = {
  [`${POLICY}f4b39fc4f7fed7e875363807faea11cc2c4cf717`]: {
    with: {
      'event-name': '${{ github.event_name }}',
      'event-path': '${{ github.event_path }}',
    },
    outputs: [],
  },
  [`${ADMISSION}fa46372b729016d992e6c198a3c7511fd7816815`]: {
    with: { 'policy-json': '${{ toJSON(steps.gate_policy.outputs) }}' },
    optional: { 'consume-full-gate': 'true' },
    outputs: ['run_broad'],
  },
};

// The commands that may stand before a lane, each with the only condition or tolerance it may have and
// the id and the outputs under which a lane may read it.
const SEED_AND_BUILD = [
  'set -euo pipefail',
  'pnpm seed:e2e',
  [
    'env -u PLAYWRIGHT -u INTERDOMESTIK_AUTOMATED NEXT_PUBLIC_SUPABASE_URL=http://127.0.0.1:54321',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY=sb_anon_test_key_local_e2e NEXT_PUBLIC_PADDLE_ENV=sandbox',
    'NEXT_PUBLIC_SENTRY_DSN= pnpm --filter @interdomestik/web run build:ci',
  ].join(' '),
].join('\n');
const FIRST_SHARD = { if: 'matrix.shardIndex == 1' };
const BEFORE = {
  'node scripts/ci/main-coverage-reuse.mjs >> "$GITHUB_OUTPUT"': {
    'continue-on-error': true,
    id: 'main_coverage_reuse',
    outputs: ['reuse'],
  },
  'node scripts/ci/main-coverage-reuse.mjs assert-identity': {
    if: "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && steps.coverage.outcome == 'success' && steps.main_coverage_reuse.outcome == 'success' && steps.main_coverage_reuse.outputs.identity != ''",
  },
  'bash scripts/ci/export-e2e-credentials.sh': {},
  'pnpm --filter @interdomestik/web run e2e:guards': {
    if: "github.event_name != 'pull_request'",
  },
  'pnpm db:migrate': { id: 'migration' },
  [SEED_AND_BUILD]: {},
  'pnpm e2e:state:setup': FIRST_SHARD,
  'pnpm --filter @interdomestik/web run e2e:gate': FIRST_SHARD,
};
// The conditions inside the repository's own actions.
const ACTION_CONDITIONS = new Set([
  ON_LINUX_HOST,
  "inputs.install-playwright == 'true'",
  MAIN_PUSH,
  `always() && ${MAIN_PUSH}`,
]);

// The commands of an action that decides whether a lane starts.
const DECIDING_COMMANDS = new Set([
  'node scripts/ci/main-e2e-reuse.mjs >> "$GITHUB_OUTPUT"',
  'case "$RESOLVER_RESULT" in success:true) reuse=1 ;; *) reuse=0 ;; esac; echo "reuse=$reuse" >> "$GITHUB_OUTPUT"',
  'node scripts/ci/legacy-validation-surface.mjs --base "$BASE_SHA" --head "$HEAD_SHA" --root "$GITHUB_WORKSPACE" >> "$GITHUB_OUTPUT"',
]);

const isLocal = uses => /^\.\/\.github\/actions\/[\w-]+$/u.test(uses);
function localAction(uses, read, place) {
  let source;
  try {
    source = read(`${uses.slice(2)}/action.yml`);
  } catch {
    refuse(place, `the action ${uses} cannot be read`);
  }
  return yaml.load(source);
}
const STEP_KEYS = ['name', 'id', 'if', 'uses', 'with', 'env', 'run', 'shell', 'continue-on-error'];
const ran = condition => condition === undefined || condition === UNLESS_CANCELLED;

const isCheckout = uses => /^actions\/checkout@(?:v\d+|[0-9a-f]{40})$/u.test(uses);

function knownUse({ uses, with: inputs, env }, place, read) {
  if (!Object.hasOwn(FIXED, uses)) exactly(inputs, INPUTS[place], place);
  if (isCheckout(uses)) return;
  if (Object.hasOwn(FIXED, uses)) {
    const { with: needed, optional } = FIXED[uses];
    if (env) refuse(place, 'other environment');
    if (!isDeepStrictEqual({ ...optional, ...inputs }, { ...optional, ...needed }))
      refuse(place, 'other inputs');
  } else if (isLocal(uses)) {
    const prepares = uses.endsWith('/setup');
    const action = localAction(uses, read, place);
    if (action?.runs?.using !== 'composite') refuse(place, `${uses} is not a composite action`);
    action.runs.steps.forEach((step, index) => {
      const at = `${uses}, step ${step?.name ?? index + 1}`;
      knownActionStep(step, at);
      if (!prepares && step.run && !DECIDING_COMMANDS.has(oneLine(step.run)))
        refuse(at, `the command is not known: ${oneLine(step.run)}`);
    });
  } else refuse(place, `the action ${uses} is not known`);
}

// What a tool of an action does inside is code under review; how it is wired is judged here.
function knownActionStep(step, place) {
  onlyKeys(step, STEP_KEYS, place);
  knownEnvironment(step.env, place);
  if (!ran(step.if) && !ACTION_CONDITIONS.has(oneLine(step.if)))
    refuse(place, `condition ${oneLine(step.if)}`);
  if (step['continue-on-error'] && oneLine(step.if) !== MAIN_PUSH) refuse(place, 'it may fail');
  if (step.uses && step.run) refuse(place, 'an action and a command');
  if (step.uses ? !TOOLS.test(step.uses) && !FIXED[step.uses] : typeof step.run !== 'string')
    refuse(place, `the action ${step.uses} is not known`);
  if (FIXED[step.uses]) knownUse(step, place);
  else exactly(step.with, INPUTS[place], place);
  if (/GITHUB_ENV/u.test(step.run)) refuse(place, 'it changes the environment of later steps');
}

/** The job works on the tree of its event and, for a lane, with the tools of this repository. */
export function knownStart(steps, isLane, place) {
  if (!isCheckout(steps[0]?.uses)) refuse(place, 'it does not begin with the checkout');
  if (isLane && !steps.some(({ uses }) => uses === './.github/actions/setup'))
    refuse(place, 'nothing sets up its tools');
}

/** A step before a lane, or of a job that the lane needs. */
export function knownStep(step, place, read) {
  onlyKeys(step, STEP_KEYS, place);
  knownEnvironment(step.env, place);
  if (step.uses) {
    if (!ran(step.if)) refuse(place, `condition ${oneLine(step.if)}`);
    if (step.run || step['continue-on-error']) refuse(place, 'it may fail');
    knownUse(step, place, read);
    return;
  }
  const command = typeof step.run === 'string' ? step.run.trim() : '';
  if (!Object.hasOwn(BEFORE, command)) refuse(place, `the command is not known: ${command}`);
  const known = BEFORE[command];
  if (!ran(step.if) && oneLine(step.if) !== known.if)
    refuse(place, `condition ${oneLine(step.if)}`);
  if (step['continue-on-error'] && !known['continue-on-error']) refuse(place, 'it may fail');
  if (step.shell && step.shell !== 'bash') refuse(place, `shell ${step.shell}`);
}

const OUTPUT = /^\$\{\{ steps\.([\w-]+)\.outputs\.([\w-]+) \}\}$/u;

/** Follows an output to the action at a fixed commit that decides it. */
export function knownOutput(value, steps, place, read) {
  const [, id, output] = OUTPUT.exec(value) ?? refuse(place, `its value is ${value}`);
  const step = decidingStep(steps, id, place);
  if (Object.hasOwn(FIXED, step.uses)) {
    if (!FIXED[step.uses].outputs.includes(output)) refuse(place, `${output} is not known`);
  } else if (isLocal(step.uses)) {
    const { outputs, runs } = localAction(step.uses, read, place);
    knownOutput(outputs?.[output]?.value, runs.steps, `${step.uses}, output ${output}`, read);
  } else refuse(place, `nothing known decides ${output}`);
}

function onlyStep(steps, id, place) {
  const found = steps.filter(step => step.id === id);
  if (found.length !== 1) refuse(place, `the step ${id} stands there ${found.length} times`);
  return found[0];
}

/** The step always runs, and what it reads comes only from earlier actions at a fixed commit. */
function decidingStep(steps, id, place) {
  const step = onlyStep(steps, id, place);
  if (!ran(step.if) || step['continue-on-error']) refuse(place, `the step ${id} may not run`);
  for (const [, read] of stepsReadBy(step, place)) {
    const source = decidingStep(steps, read, place);
    if (steps.indexOf(source) >= steps.indexOf(step))
      refuse(place, `the step ${read} comes too late for the step ${id}`);
    if (!Object.hasOwn(FIXED, source.uses))
      refuse(place, `nothing known decides what the step ${read} says`);
  }
  return step;
}

/** The steps that a lane's own step reads stand before it, and a known command writes their outputs. */
export function knownReads(step, before, place) {
  for (const [, id, output] of stepsReadBy(step, place)) {
    const source = onlyStep(before, id, place);
    const known = BEFORE[source.run?.trim()];
    if (known?.id !== id || (output && !known.outputs?.includes(output)))
      refuse(place, `nothing known decides what the step ${id} says`);
  }
}

const READS = /\bsteps\.([\w-]+)\.(?:outcome|outputs(?:\.([\w-]+))?)(?![\w.[-])/gu;

/** The ids, with the output if one is named, of the steps in a condition, inputs and environment. */
function stepsReadBy({ if: condition, with: inputs, env }, place) {
  const text = JSON.stringify([condition, inputs, env]);
  // Another way to write the same, such as an index in brackets, is not followed but refused.
  if (/\bsteps\b/u.test(text.replaceAll(READS, '')))
    refuse(place, 'it reads a step in another form');
  return [...text.matchAll(READS)];
}
