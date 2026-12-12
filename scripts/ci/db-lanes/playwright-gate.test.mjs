import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fixtureSource, inventoryFixture } from './inventory-fixture.mjs';
import yaml from 'js-yaml';
import { selectsKsGate } from './playwright-gate.mjs';
import { repoRoot, repositoryInventory } from './inventory.mjs';

test('a browser spec with database fixtures requires an individual exclusion', t => {
  const file = 'apps/web/e2e/gate/fixture/database-helpers.spec.ts';
  const root = inventoryFixture(t, [[file, fixtureSource('browser-spec')]]);
  assert.throws(() => repositoryInventory(root), {
    message: `Database tests with no CI lane: ${file}`,
  });

  const manifest = join(root, 'scripts/ci/db-lanes/exclusions.json');
  const exclusions = JSON.parse(readFileSync(manifest, 'utf8'));
  const exclusion = {
    file,
    reason: 'Runs in the Playwright gate lanes with database fixtures.',
    owner: 'Web E2E',
    removeWhen: 'A standalone database proof replaces the fixture.',
  };
  writeFileSync(manifest, JSON.stringify([...exclusions, exclusion]));
  assert.deepEqual(
    repositoryInventory(root).find(row => row.file === file),
    {
      file,
      lanes: [],
      exclusion,
    }
  );
});

test('browser coverage requires the PR gate step, KS matrix entry and gate path', () => {
  const read = file => readFileSync(join(repoRoot, file), 'utf8');
  const workflow = yaml.load(read('.github/workflows/e2e-pr.yml'));
  const runner = read('scripts/run-e2e-lane.mjs');
  assert.ok(selectsKsGate(workflow, runner));
  assert.ok(!selectsKsGate(workflow, runner.replace('e2e/gate', 'e2e/other')));
  const job = workflow.jobs['e2e-runner'];
  const gate = job.steps.find(step => step.name === 'Run PR E2E Gate');
  gate['continue-on-error'] = true;
  assert.ok(!selectsKsGate(workflow, runner));
  delete gate['continue-on-error'];
  job.strategy.matrix.include = job.strategy.matrix.include.filter(
    row => row.lane !== 'gate-ks-sq'
  );
  assert.ok(!selectsKsGate(workflow, runner));
});
