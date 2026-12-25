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
  if (file !== `.github/workflows/${name}`) return read(file);
  const workflow = yaml.load(read(file));
  const [part, key, value] = change(workflow);
  part[key] = value;
  return yaml.dump(workflow);
};
const stepOf = (workflow, { job, name }) =>
  workflow.jobs[job].steps.find(step => step.name === name);

test('the workflows as they stand prove the command of every lane', () => {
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
    };
    for (const [what, change] of Object.entries(changes))
      assert.throws(() => laneCommands(changed(step.file, change)), Error, what);
  });

test('a prerequisite job that is switched off takes the credit of its lane', () => {
  for (const [file, job] of [
    ['ci.yml', 'validation-surface'],
    ['e2e-pr.yml', 'e2e-preflight'],
    ['database-lanes.yml', 'advisory-validation-surface'],
  ])
    assert.throws(
      () => laneCommands(changed(file, workflow => [workflow.jobs[job], 'if', false])),
      new RegExp(`condition of job ${job}`, 'u')
    );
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
