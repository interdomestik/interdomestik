import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCurrentMerge,
  M4_HOSTED_ACTIONS_APP_ID,
  M4_HOSTED_REPOSITORY,
  M4_HOSTED_STEPS,
  M4_HOSTED_WORKFLOW,
  needsFullForPaths,
  requireCheckRun,
  requireDeliveryGate,
  selectJobSteps,
  selectRun,
} from './m4-hosted-jobs.mjs';

const [headSha, baseSha, mergeSha, treeSha] = ['a', 'b', 'c', 'd'].map(value => value.repeat(40));
const tuple = { pr: 2314, headSha, baseSha, mergeSha, treeSha };
const positive = { status: 'completed', conclusion: 'success' };
const repo = { full_name: M4_HOSTED_REPOSITORY };
const gitHead = { sha: headSha, tree: { sha: treeSha } };
const gitMerge = {
  sha: mergeSha,
  tree: { sha: treeSha },
  parents: [{ sha: baseSha }, { sha: headSha }],
};
const livePull = {
  number: 2314,
  state: 'open',
  draft: false,
  merge_commit_sha: mergeSha,
  base: { ref: 'main', sha: baseSha, repo },
  head: { ref: 'codex/ordinary-branch', sha: headSha, repo },
};
const runRecord = () => ({
  id: 47700413941,
  check_suite_id: 128970623165,
  workflow_id: 220898374,
  path: M4_HOSTED_WORKFLOW,
  head_sha: headSha,
  event: 'pull_request',
  repository: repo,
  head_repository: repo,
  run_attempt: 1,
  status: 'completed',
  pull_requests: [{ number: 2314, head: { sha: headSha }, base: { sha: baseSha, ref: 'main' } }],
});

function jobFixture(name, run = runRecord()) {
  const id = 146243033469;
  const steps = M4_HOSTED_STEPS[name].map((step, index) => ({
    ...positive,
    name: step,
    number: index + 5,
  }));
  const job = { ...positive, name, id, run_id: run.id, run_attempt: 1, head_sha: headSha, steps };
  const check = {
    ...positive,
    name,
    id,
    head_sha: headSha,
    check_suite: { id: run.check_suite_id },
    app: { id: M4_HOSTED_ACTIONS_APP_ID },
    details_url: `https://github.com/${M4_HOSTED_REPOSITORY}/actions/runs/${run.id}/job/${id}`,
  };
  return { job, check };
}

test('admits the exact open PR, frozen run, named command steps and GitHub check runs', () => {
  assert.doesNotThrow(() => assertCurrentMerge(livePull, gitMerge, gitHead, tuple));
  const candidate = runRecord();
  const run = selectRun([candidate], candidate.workflow_id, tuple);
  assert.equal(run, candidate);
  for (const jobName of Object.keys(M4_HOSTED_STEPS)) {
    const { job, check } = jobFixture(jobName, run);
    const proof = selectJobSteps(jobName, [job], run);
    assert.equal(proof.jobId, job.id);
    assert.deepEqual(
      proof.steps.map(step => step.name),
      M4_HOSTED_STEPS[jobName]
    );
    assert.doesNotThrow(() => requireCheckRun(check, run, jobName, job.id));
  }
});

test('a green CI job does not certify a skipped, neutral, cancelled, missing or renamed step', () => {
  for (const changed of ['skipped', 'neutral', 'cancelled', 'failure']) {
    const { job } = jobFixture('e2e-gate');
    job.steps[0].conclusion = changed;
    assert.throws(() => selectJobSteps('e2e-gate', [job], runRecord()), /did not run/u);
  }
  const { job } = jobFixture('unit');
  job.steps[1].name = 'Reuse Coverage Report';
  assert.throws(
    () => selectJobSteps('unit', [job], runRecord()),
    /missing or ambiguous Coverage Gate/u
  );
  job.steps[1].name = 'Coverage Gate';
  job.steps.push({ ...job.steps[0], number: 10 });
  assert.throws(() => selectJobSteps('unit', [job], runRecord()), /ambiguous Release Gate/u);
});

test('a fresh main merge ref does not certify an older CI event on the same head', () => {
  const run = runRecord();
  run.pull_requests[0].base.sha = 'e'.repeat(40);
  assert.doesNotThrow(() => assertCurrentMerge(livePull, gitMerge, gitHead, tuple));
  assert.throws(() => selectRun([run], run.workflow_id, tuple), /frozen PR head and base/u);
  run.pull_requests = [];
  assert.throws(() => selectRun([run], run.workflow_id, tuple), /associated PR/u);
  assert.throws(
    () => selectRun([{ ...run, head_sha: 'e'.repeat(40) }], run.workflow_id, tuple),
    /no unique/u
  );
});

test('requires the current ordered merge parents and exact head and merge trees', () => {
  for (const [merge, head] of [
    [{ ...gitMerge, parents: gitMerge.parents.toReversed() }, gitHead],
    [{ ...gitMerge, tree: { sha: headSha } }, gitHead],
    [gitMerge, { ...gitHead, tree: { sha: mergeSha } }],
  ]) {
    assert.throws(() => assertCurrentMerge(livePull, merge, head, tuple), /parents or tree/u);
  }
  const train = { ...livePull, head: { ...livePull.head, ref: 'train-validation/train-1' } };
  assert.throws(() => assertCurrentMerge(train, gitMerge, gitHead, tuple), /changed/u);
});

test('refuses stale attempts, another provider and missing exact delivery gate', () => {
  const run = runRecord();
  assert.throws(
    () =>
      selectRun([run, { ...run, id: run.id + 1, status: 'in_progress' }], run.workflow_id, tuple),
    /attempt/u
  );
  const { job, check } = jobFixture('static', run);
  assert.throws(() => selectJobSteps('static', [job], { ...run, run_attempt: 2 }), /this attempt/u);
  assert.throws(
    () => requireCheckRun({ ...check, app: { id: 0 } }, run, job.name, job.id),
    /GitHub Actions/u
  );
  const delivery = { ...check, name: 'delivery-gate' };
  assert.doesNotThrow(() => requireDeliveryGate([delivery], headSha));
  assert.throws(() => requireDeliveryGate([], headSha), /unavailable/u);
  assert.throws(
    () => requireDeliveryGate([{ ...delivery, head_sha: baseSha }], headSha),
    /exact head/u
  );
});

test('requires full evidence for either side of a protected rename and for nested runner configuration', () => {
  assert.equal(needsFullForPaths(['apps/web/src/admin/page.tsx']), false);
  for (const affected of [
    '.github/workflows/ci.yml',
    'scripts/guards.ts',
    'tools/setup',
    'packages/database/package.json',
    'pnpm-lock.yaml',
    'apps/web/playwright.config.ts',
    'packages/qa/vitest.setup.ts',
    'packages/domain/test/test-runner.ts',
  ]) {
    assert.equal(needsFullForPaths([affected, 'apps/web/src/admin/page.tsx']), true, affected);
  }
});
