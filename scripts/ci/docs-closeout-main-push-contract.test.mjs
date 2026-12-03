import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = yaml.load(fs.readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));

const verdict = yaml.load(
  fs.readFileSync(path.join(root, '.github/actions/ci-audit-verdict/action.yml'), 'utf8')
).runs;

test('docs-only closeout merges skip main-push CI without weakening PR checks', () => {
  assert.deepEqual(workflow.on.push['paths-ignore'], ['docs/**', 'scripts/repo-size-budget.json']);
  assert.equal(workflow.on.pull_request['paths-ignore'], undefined);

  for (const requiredJob of ['validation-surface', 'audit', 'static', 'unit', 'e2e-gate']) {
    assert.ok(workflow.jobs[requiredJob], `missing required CI job: ${requiredJob}`);
  }

  const auditSteps = workflow.jobs.audit.steps;
  const checkout = auditSteps.find(step => step.uses?.startsWith('actions/checkout@'));
  const setup = verdict.steps.find(step => step.uses === './.github/actions/setup');
  const governanceAudit = verdict.steps.find(
    step => step.name === 'Run lightweight governance audits'
  );

  assert.equal(checkout.if, undefined);
  assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/u);
  assert.equal(setup.if, undefined);
  // Each audit on its own line, never chained with `&&` (behaviour: governance-audit-step.test.mjs).
  for (const audit of ['track:audit', 'plan:audit', 'repo:size:check']) {
    assert.match(governanceAudit.run, new RegExp(`^pnpm ${audit} \\|\\| failed=`, 'mu'));
  }
  assert.doesNotMatch(governanceAudit.run, /pnpm track:audit &&/u);
  assert.match(governanceAudit.run, /pnpm test:delivery-safety/u);
  assert.match(governanceAudit.run, /pnpm legacy:validate/u);
  assert.match(governanceAudit.run, /if \[\[ "\$RUN_BROAD" != "true" \]\]/u);
  assert.match(governanceAudit.run, /docs-closeout-main-push-contract\.test\.mjs/u);
  assert.match(governanceAudit.run, /z620-parity-policy\.test\.mjs/u);
});
