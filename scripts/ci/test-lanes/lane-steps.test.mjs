import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { LANE_STEPS } from './lane-steps.mjs';
import { laneCommands, repoRoot } from './membership.mjs';

const read = file => readFileSync(join(repoRoot, file), 'utf8');
/** The repository with one workflow changed in memory. */
const changed = (name, change) => file => {
  if (file !== (name.includes('/') ? name : `.github/workflows/${name}`)) return read(file);
  const workflow = yaml.load(read(file));
  const [part, key, value] = change(workflow);
  part[key] = value;
  return yaml.dump(workflow);
};
const stepOf = (workflow, { job, name }) =>
  workflow.jobs[job].steps.find(step => step.name === name);

test('the workflows as they stand lead to the command of every lane', () => {
  const { invocations, releaseGate, strict } = laneCommands(read);
  assert.equal(invocations.length, 3);
  assert.ok(releaseGate.length > 20);
  assert.ok(strict.flat().includes('e2e/golden/subscription-entry.spec.ts'));
  for (const { file } of Object.values(LANE_STEPS))
    assert.doesNotThrow(
      () => laneCommands(changed(file, workflow => [workflow, 'name', 'Unchanged'])),
      file
    );
});

for (const [lane, step] of Object.entries(LANE_STEPS))
  test(`no credit for the lane ${lane} when its step may not run`, () => {
    const { run } = stepOf(yaml.load(read(`.github/workflows/${step.file}`)), step);
    const changes = {
      'step switched off': w => [stepOf(w, step), 'if', false],
      'unknown condition': w => [stepOf(w, step), 'if', "github.actor == 'nobody'"],
      'red counts as green': w => [stepOf(w, step), 'continue-on-error', true],
      'another shell': w => [stepOf(w, step), 'shell', 'true {0}'],
      'another folder': w => [stepOf(w, step), 'working-directory', 'docs'],
      'command only in a comment': w => [stepOf(w, step), 'run', `# ${run}`],
      'end before the command': w => [stepOf(w, step), 'run', `exit 0\n${run}`],
      'step gone': w => [stepOf(w, step), 'name', 'other'],
      'job switched off': w => [w.jobs[step.job], 'if', false],
      'unknown prerequisite': w => [w.jobs[step.job], 'needs', ['other']],
      'other matrix': w => [w.jobs[step.job], 'strategy', { matrix: { shardIndex: [2] } }],
      'event gone': w => [w, 'on', { workflow_dispatch: {} }],
      'only for some files': w => [w, 'on', { pull_request: { branches: ['**'], paths: ['x'] } }],
      'only for some branches': w => [w, 'on', { pull_request: { branches: ['release'] } }],
      'a night that never comes': w => [w, 'on', { schedule: [{ cron: '0 0 31 2 *' }] }],
      'too little time': w => [w.jobs[step.job], 'timeout-minutes', 1],
      'other machine': w => [w.jobs[step.job], 'runs-on', 'self-hosted'],
      'defaults of the job': w => [w.jobs[step.job], 'defaults', { run: { shell: 'true {0}' } }],
      'defaults of the workflow': w => [w, 'defaults', { run: { 'working-directory': 'docs' } }],
      'unknown setting of the step': w => [stepOf(w, step), 'timeout-minutes', 1],
      'filter in the step': w => [stepOf(w, step), 'env', { NODE_OPTIONS: '--test-only' }],
      'filter in the job': w => [w.jobs[step.job], 'env', { VITEST_SHARD: '1/9' }],
      'filter in the workflow': w => [w, 'env', { NODE_OPTIONS: '--import ./skip.mjs' }],
      'end of the job before it': w => [w.jobs[step.job].steps, 0, { run: 'exit 0' }],
      'other tree': w => [w.jobs[step.job].steps[0], 'with', { ref: 'release' }],
    };
    for (const [what, change] of Object.entries(changes))
      assert.throws(() => laneCommands(changed(step.file, change)), Error, what);
  });

/** What can go wrong with one step, whatever it does. */
const SWITCHED = [
  ['if', false],
  ['if', "github.event_name == 'release'"],
  ['if', '${{ failure() }}'],
  ['timeout-minutes', 1],
  ['env', { NODE_OPTIONS: '--test-only' }],
];

test('no credit when any step before a lane, or of a job that it needs, may not run', () => {
  const seen = new Set();
  for (const { file, job, name } of Object.values(LANE_STEPS)) {
    const { jobs } = yaml.load(read(`.github/workflows/${file}`));
    const upTo = jobs[job].steps.findIndex(step => step.name === name);
    const path = [
      [job, upTo],
      ...[jobs[job].needs ?? []].flat().map(n => [n, jobs[n].steps.length]),
    ];
    for (const [owner, count] of path)
      for (let index = 0; index < count; index += 1) seen.add(`${file} ${owner} ${index}`);
  }
  assert.ok(seen.size > 30);
  for (const at of seen) {
    const [file, job, index] = at.split(' ');
    for (const [key, value] of SWITCHED)
      assert.throws(
        () => laneCommands(changed(file, w => [w.jobs[job].steps[index], key, value])),
        new RegExp(`${file}, job ${job}`, 'u'),
        `${at}: ${key} ${value}`
      );
  }
});

const SURFACES = [
  ['ci.yml', 'validation-surface', 'validation'],
  ['e2e-pr.yml', 'e2e-preflight', 'certification'],
  ['database-lanes.yml', 'advisory-validation-surface', 'validation'],
];

test('a job that a lane needs takes the credit when it, or its answer, is gone', () => {
  for (const [file, name, id] of SURFACES) {
    const job = w => w.jobs[name];
    const decides = w => job(w).steps.find(step => step.id === id);
    const changes = {
      'job switched off': w => [job(w), 'if', false],
      'job may fail': w => [job(w), 'continue-on-error', true],
      'answer fixed to no': w => [job(w), 'outputs', { run_broad: 'false' }],
      'answer missing': w => [job(w), 'outputs', {}],
      'answer of nobody': w => [
        job(w),
        'outputs',
        { run_broad: '${{ steps.no.outputs.run_broad }}' },
      ],
      'other answer': w => [job(w), 'outputs', { run_broad: `\${{ steps.${id}.outputs.no }}` }],
      'mixed answer': w => [
        job(w),
        'outputs',
        { run_broad: `\${{ steps.${id}.outputs.run_broad && false }}` },
      ],
      'other id': w => [decides(w), 'id', 'other'],
      'other action': w => [decides(w), 'uses', './.github/actions/other'],
      'action at a moving name': w => [decides(w), 'uses', 'interdomestik/interdomestik@main'],
      'other inputs': w => [decides(w), 'with', { 'policy-json': '{}' }],
      'command in its place': w => [
        job(w).steps,
        job(w).steps.indexOf(decides(w)),
        { id, run: ':' },
      ],
    };
    for (const [what, change] of Object.entries(changes))
      assert.throws(
        () => laneCommands(changed(file, change)),
        /is not a known way to a lane/u,
        `${file}: ${what}`
      );
  }
});

test('an action behind the answer, or behind the setup, is read to its end', () => {
  const surface = '.github/actions/validation-surface/action.yml';
  const setup = '.github/actions/setup/action.yml';
  const decides = (action, id) => action.runs.steps.find(step => step.id === id);
  const install = action => action.runs.steps.find(step => step.name === 'Install dependencies');
  const changes = [
    [surface, a => [decides(a, 'certification'), 'if', false]],
    [surface, a => [decides(a, 'certification'), 'if', "github.event_name == 'push'"]],
    [surface, a => [decides(a, 'certification'), 'continue-on-error', true]],
    [surface, a => [decides(a, 'certification'), 'with', { 'policy-json': '{}' }]],
    [surface, a => [decides(a, 'certification'), 'id', 'other']],
    // The step that decides reads the answer of this one.
    [
      surface,
      a => [
        decides(a, 'gate_policy'),
        'if',
        "github.event_name == 'push' && github.ref == 'refs/heads/main'",
      ],
    ],
    [surface, a => [decides(a, 'gate_policy'), 'id', 'other']],
    [surface, a => [a.outputs.run_broad, 'value', 'false']],
    [surface, a => [a.outputs.run_broad, 'value', '${{ steps.gate_policy.outputs.should_run }}']],
    [surface, a => [a.runs, 'using', 'node24']],
    [setup, a => [install(a), 'if', false]],
    [setup, a => [install(a), 'run', 'echo NODE_OPTIONS=--test-only >> "$GITHUB_ENV"']],
    [setup, a => [install(a), 'env', { VITEST_SHARD: '1/9' }]],
    [setup, a => [install(a), 'continue-on-error', true]],
  ];
  for (const [file, change] of changes)
    assert.throws(
      () => laneCommands(changed(file, change)),
      /is not a known way to a lane/u,
      String(change)
    );
});

/** A step that answers in the place of a known one, under its id. */
const answers = (id, ...lines) => ({
  id,
  shell: 'bash',
  run: lines.map(line => `echo "${line}" >> "$GITHUB_OUTPUT"`).join('\n'),
});

test('every step whose answer decides is judged by what it runs', () => {
  const action = '.github/actions/validation-surface/action.yml';
  const NO = ['should_run=false', 'run_full=false', 'force_full=false'];
  const inAction = change => [action, a => [a.runs.steps, ...change(a.runs.steps)]];
  const inJob = (file, job, change) => [
    file,
    w => [w.jobs[job].steps, ...change(w.jobs[job].steps)],
  ];
  const at = (steps, id) => steps.findIndex(step => step.id === id);
  const replace = (id, step) => steps => [at(steps, id), step];
  const alter = (id, change) => steps => [at(steps, id), { ...steps[at(steps, id)], ...change }];
  const preflight = change => inJob('e2e-pr.yml', 'e2e-preflight', change);
  const unit = change => inJob('ci.yml', 'unit', change);
  const changes = {
    // The input of review round 3.
    'policy answered by a command': inAction(replace('gate_policy', answers('gate_policy', ...NO))),
    'the same before the browser gate': preflight(
      replace('gate_policy', answers('gate_policy', ...NO))
    ),
    'policy of another action': inAction(
      alter('gate_policy', { uses: './.github/actions/setup', with: undefined })
    ),
    'policy of another commit': preflight(
      alter('gate_policy', { uses: `interdomestik/interdomestik/x@${'0'.repeat(40)}` })
    ),
    'policy with another event': inAction(alter('gate_policy', { with: { 'event-name': 'push' } })),
    'policy with a setting of its own': inAction(
      alter('gate_policy', { env: { PR_DRAFT: 'true' } })
    ),
    'admission by a command': inAction(
      replace('certification', answers('certification', 'run_broad=false'))
    ),
    'admission with a setting of its own': preflight(
      alter('certification', { env: { PR_DRAFT: 'true' } })
    ),
    'two steps with the id': inAction(steps => [steps.length, steps[at(steps, 'gate_policy')]]),
    'policy after its reader': inAction(steps => {
      const [policy] = steps.splice(at(steps, 'gate_policy'), 1);
      return [steps.length, policy];
    }),
    'another command inside the deciding action': inAction(
      alter('legacy_validation', { run: 'node scripts/other.mjs' })
    ),
    'reuse answered by a command': unit(
      replace('main_coverage_reuse', answers('main_coverage_reuse', 'reuse=true'))
    ),
    'reuse answered by a step that says nothing of it': unit(
      alter('main_coverage_reuse', { run: 'bash scripts/ci/export-e2e-credentials.sh' })
    ),
  };
  for (const [what, [file, change]] of Object.entries(changes))
    assert.throws(() => laneCommands(changed(file, change)), /is not a known way to a lane/u, what);
});

test('a script behind a lane that no longer does its work takes the credit', () => {
  for (const [name, from, to] of [
    ['package.json', 'contract-test-shards.mjs parallel', 'contract-test-shards.mjs core'],
    ['package.json', 'tsx --test scripts/release-gate/', 'echo scripts/release-gate/'],
    ['package.json', '@interdomestik/domain-* test:unit', '@interdomestik/domain-* test:none'],
    ['apps/web/package.json', 'bash scripts/e2e-strict-guards.sh', 'true'],
    ['scripts/run-e2e-lane.mjs', "'--grep', '@smoke'", "'--grep', '@other'"],
    ['scripts/run-e2e-lane.mjs', "'e2e/smoke/ida-dashboard-smoke.spec.ts'", "'--list'"],
    ['scripts/run-e2e-lane.mjs', "'e2e/gate/front-door-session-context.spec.ts'", "'--list'"],
    [
      '.github/workflows/e2e-nightly.yml',
      'exec playwright test e2e/golden/sub',
      'exec playwright test --list e2e/golden/sub',
    ],
  ]) {
    assert.ok(read(name).includes(from), from);
    const altered = file => (file === name ? read(file).replaceAll(from, to) : read(file));
    assert.throws(() => laneCommands(altered), Error, `${name}: ${to}`);
  }
});
