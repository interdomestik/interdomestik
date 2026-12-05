import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { contractBash } from './verification-evidence/worker-profile.mjs';

import yaml from 'js-yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const workflow = yaml.load(readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8'));
const validationJob = workflow.jobs['validation-surface'];
const action = yaml.load(
  readFileSync(path.join(root, '.github/actions/validation-surface/action.yml'), 'utf8')
);
const validation = {
  steps: action.runs.steps,
  outputs: Object.fromEntries(
    Object.entries(action.outputs).map(([key, value]) => [key, value.value])
  ),
};
const e2e = workflow.jobs['e2e-gate'];

function step(job, name) {
  return job.steps.find(value => value?.name === name);
}

function normalizedReuse(rawReuse, resolverOutcome) {
  const directory = mkdtempSync(path.join(tmpdir(), 'ci01-reuse-'));
  const output = path.join(directory, 'github-output');
  const normalizer = step(validation, 'Normalize main E2E reuse decision');
  try {
    const result = spawnSync(contractBash(), ['-c', `set -euo pipefail\n${normalizer.run}`], {
      encoding: 'utf8',
      env: {
        GITHUB_OUTPUT: output,
        PATH: '/usr/bin:/bin',
        RESOLVER_RESULT: `${resolverOutcome}:${rawReuse}`,
      },
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, 'utf8');
  } finally {
    rmSync(directory, { force: true, recursive: true });
  }
}

test('main CI resolves exact-tree reuse with bounded read-only evidence access', () => {
  assert.deepEqual(workflow.permissions, { contents: 'read' });
  for (const [name, job] of Object.entries(workflow.jobs)) {
    const expected = ['validation-surface', 'audit', 'unit'].includes(name)
      ? { actions: 'read', contents: 'read', 'pull-requests': 'read' }
      : { contents: 'read' };
    assert.deepEqual(job.permissions ?? workflow.permissions, expected, name);
  }

  assert.equal(validationJob.steps[1].uses, './.github/actions/validation-surface');
  for (const key of Object.keys(action.outputs))
    assert.equal(validationJob.outputs[key], '${{ steps.validation.outputs.' + key + ' }}');
  const resolver = step(validation, 'Resolve main E2E exact-tree reuse');
  assert.ok(resolver);
  assert.equal(resolver.id, 'main_e2e_reuse_raw');
  assert.equal(resolver['continue-on-error'], true);
  assert.equal(resolver.if, "github.event_name == 'push' && github.ref == 'refs/heads/main'");
  assert.equal(resolver.env.GITHUB_TOKEN, '${{ github.token }}');
  assert.equal(resolver.run, 'node scripts/ci/main-e2e-reuse.mjs >> "$GITHUB_OUTPUT"');
  const normalizer = step(validation, 'Normalize main E2E reuse decision');
  assert.ok(normalizer);
  assert.equal(normalizer.id, 'main_e2e_reuse_safe');
  assert.equal(
    normalizer.if,
    "always() && github.event_name == 'push' && github.ref == 'refs/heads/main'"
  );
  assert.equal(
    normalizer.env.RESOLVER_RESULT,
    '${{ steps.main_e2e_reuse_raw.outcome }}:${{ steps.main_e2e_reuse_raw.outputs.reuse }}'
  );
  assert.equal(validation.outputs.main_e2e_reuse, '${{ steps.main_e2e_reuse_safe.outputs.reuse }}');
  assert.equal(validation.outputs.main_e2e_reuse_reason, undefined);
});

test('normalizer accepts only exact lowercase true from a successful resolver', () => {
  assert.equal(normalizedReuse('true', 'success'), 'reuse=1\n');
  for (const raw of ['TRUE', 'True', ' true', 'true ', '']) {
    assert.equal(normalizedReuse(raw, 'success'), 'reuse=0\n', JSON.stringify(raw));
  }
  assert.equal(normalizedReuse('true', 'failure'), 'reuse=0\n');
});

test('only the main browser suite consumes the exact true reuse decision', () => {
  const suite = step(e2e, 'E2E Gate Suite');
  assert.equal(
    suite.if,
    "github.event_name != 'pull_request' && needs.validation-surface.outputs.main_e2e_reuse != '1'"
  );
  assert.equal(suite.run, 'node scripts/ci/code-login-proof-pair.mjs -- pnpm e2e:gate');
  assert.equal(suite.env.IDENTITY_CODE_LOGIN, 'open');

  for (const name of [
    'Generate ephemeral E2E credentials',
    'Enforce E2E Best Practices',
    'Prepare E2E Database',
    'RLS Integration Test',
  ]) {
    const candidate = step(e2e, name);
    assert.ok(candidate, name);
    assert.doesNotMatch(candidate.if ?? '', /main_e2e_reuse/u, name);
  }
  const setup = e2e.steps.find(candidate => candidate?.uses === './.github/actions/setup');
  assert.doesNotMatch(setup.if ?? '', /main_e2e_reuse/u);
  assert.equal(e2e.if, "needs.validation-surface.outputs.run_broad == 'true'");
});

test('workflow does not trust the reason output or condition the whole job', () => {
  const source = readFileSync(path.join(root, '.github/workflows/ci.yml'), 'utf8');
  assert.doesNotMatch(step(e2e, 'E2E Gate Suite').if, /main_e2e_reuse_reason/u);
  assert.doesNotMatch(e2e.if, /main_e2e_reuse/u);
  assert.equal((source.match(/main_e2e_reuse != '1'/gu) ?? []).length, 1);
});
