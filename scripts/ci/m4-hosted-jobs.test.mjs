import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCurrentMerge,
  M4_DELIVERY_WORKFLOW,
  M4_HOSTED_ACTIONS_APP_ID,
  M4_HOSTED_REPOSITORY,
  M4_HOSTED_STEPS,
  M4_HOSTED_WORKFLOW,
  needsFullForPaths,
  requireCheckRun,
  requireDeliverySnapshot,
  selectDeliveryCheck,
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
  ...positive,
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

test('only a successful CI run can supply delegated evidence', () => {
  for (const conclusion of ['failure', 'cancelled', 'neutral', 'skipped', null, undefined]) {
    const run = { ...runRecord(), conclusion };
    assert.throws(() => selectRun([run], run.workflow_id, tuple), /attempt/u);
  }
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

test('refuses stale CI attempts or a different provider', () => {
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
});

test('delivery snapshot must come from the exact current delivery job for this PR and tested merge', () => {
  const run = { ...runRecord(), path: M4_DELIVERY_WORKFLOW, workflow_id: 340709724 };
  const { job, check } = jobFixture('static', run);
  job.name = 'delivery-gate';
  check.name = job.name;
  const digest = 'f'.repeat(64);
  const marker = value =>
    `feedback-snapshot:v1:${value.pr}:${value.baseSha}:${value.headSha}:${value.mergeSha}:${digest}`;
  job.steps = [{ ...positive, number: 4, name: marker(tuple) }];
  assert.deepEqual(selectDeliveryCheck([check], headSha), { check, runId: run.id });
  assert.deepEqual(requireDeliverySnapshot(check, run.workflow_id, run, [job], tuple), {
    runId: run.id,
    attempt: 1,
    jobId: job.id,
    step: 4,
  });
  assert.throws(() => selectDeliveryCheck([], headSha), /unavailable/u);
  assert.throws(
    () => selectDeliveryCheck([{ ...check, head_sha: baseSha }], headSha),
    /exact head/u
  );
  for (const changed of [
    { ...tuple, pr: 2315 },
    { ...tuple, baseSha: headSha },
    { ...tuple, mergeSha: headSha },
  ]) {
    job.steps[0].name = marker(changed);
    assert.throws(
      () => requireDeliverySnapshot(check, run.workflow_id, run, [job], tuple),
      /snapshot does not prove/u
    );
  }
  job.steps[0].name = marker(tuple);
  assert.throws(
    () => requireDeliverySnapshot(check, run.workflow_id, { ...run, run_attempt: 2 }, [job], tuple),
    /expected attempt/u
  );
  for (const invalid of [undefined, 0, -1, 1.5, '4']) {
    job.steps[0].number = invalid;
    assert.throws(
      () => requireDeliverySnapshot(check, run.workflow_id, run, [job], tuple),
      /snapshot does not prove/u
    );
  }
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
    'packages/database/test/pg16/scratch-database.ts',
    'packages/database/test/rls-test-connection.ts',
    'packages/domain/src/lookups/__tests__/support.fixture.ts',
    'apps/web/src/test/console-error-filter.ts',
    'apps/web/src/test/coverage-matrix-test-utils.ts',
    'apps/web/e2e/utils/navigation.ts',
    'packages/domain/src/lookups/test-support/deep/fixtures.ts',
    'apps/web/src/features/example/behavior.test.ts',
  ]) {
    assert.equal(needsFullForPaths([affected, 'apps/web/src/admin/page.tsx']), true, affected);
  }
});
