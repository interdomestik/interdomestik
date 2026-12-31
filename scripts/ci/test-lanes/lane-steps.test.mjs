import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { LANE_STEPS } from './lane-steps.mjs';
import { checkWays, DIGESTS, trackedActions } from './way.mjs';
import { laneCommands } from './lane-commands.mjs';
import { main, repoRoot } from './membership.mjs';

const read = file => readFileSync(join(repoRoot, file), 'utf8');
const control = checkWays(repoRoot);

test('unchanged commands select the coverage, release and strict lists', () => {
  const { invocations, releaseGate, strict } = laneCommands(read);
  assert.equal(invocations.length, 3);
  assert.ok(releaseGate.length > 20);
  assert.ok(strict.flat().includes('e2e/golden/subscription-entry.spec.ts'));
});

test('even after recording, each lane requires exactly one copy of each named step and its command', () => {
  for (const { file, job, names } of Object.values(LANE_STEPS)) {
    const path = `.github/workflows/${file}`;
    const workflow = yaml.load(read(path));
    const steps = workflow.jobs[job].steps;
    const altered = file => (file === path ? yaml.dump(workflow) : read(file));
    for (const name of names) {
      const step = steps.find(item => item.name === name);
      const refused = () => assert.throws(() => laneCommands(altered, control), Error, name);
      steps.push(step);
      refused();
      steps.pop();
      step.name = 'other';
      refused();
      step.name = name;
      const run = step.run;
      step.run = 'echo changed';
      refused();
      step.run = run;
    }
  }
});

test('a script behind a lane that no longer does its work takes the credit', () => {
  for (const [name, from, to] of [
    ['package.json', 'contract-test-shards.mjs parallel', 'contract-test-shards.mjs core'],
    ['package.json', 'tsx --test scripts/release-gate/', 'echo scripts/release-gate/'],
    ['package.json', '@interdomestik/domain-* test:unit', '@interdomestik/domain-* test:none'],
    ['apps/web/package.json', 'bash scripts/e2e-strict-guards.sh', 'true'],
    ['scripts/run-e2e-lane.mjs', "'pr-ks': gateLane([ksSq], true)", "'pr-ks': gateLane([], true)"],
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
    assert.throws(() => laneCommands(altered, control), Error, `${name}: ${to}`);
  }
});

test('--record updates only the requested entry without starting runners', t => {
  const root = mkdtempSync(join(tmpdir(), 'record-way-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = '.github/workflows/e2e-nightly.yml';
  const recorded = { ...control.recorded, [path]: 'old', unrelated: 'unchanged' };
  for (const file of [DIGESTS, ...control.files.keys()]) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file === DIGESTS ? JSON.stringify(recorded) : read(file));
  }
  const run = file => main(['--record', file], root, trackedActions(repoRoot));
  assert.throws(() => run('unrelated'), /not on a way/u);
  run(path);
  assert.deepEqual(JSON.parse(readFileSync(join(root, DIGESTS))), {
    ...recorded,
    [path]: control.recorded[path],
  });
});
