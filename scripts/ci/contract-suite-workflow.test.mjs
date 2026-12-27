import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import yaml from 'js-yaml';
import { selectContractSuite } from './contract-suite-surface.mjs';
import { evaluateExactHeadCertification } from './exact-head-certification-lib.mjs';
import { evaluatePrGatePolicy } from './pr-gate-policy-lib.mjs';
import { evaluateValidationSurface } from './validation-surface-policy-lib.mjs';

const workflow = file =>
  readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8');
const ci = yaml.load(workflow('ci.yml'));
const audit = ci.jobs.audit;
const verdict = yaml.load(
  readFileSync(
    new URL('../../.github/actions/ci-audit-verdict/action.yml', import.meta.url),
    'utf8'
  )
).runs;
const caller = ci.jobs['audit-contracts'];
const lanes = yaml.load(workflow('ci-audit-contracts.yml'));
const step = verdict.steps.find(item => item.name === 'Run Audits');
const condition =
  "github.event_name != 'pull_request' || github.event.pull_request.draft == false || needs.validation-surface.outputs.run_broad == 'true'";

test('the workflow verifier CLI refuses missing or unusable jobs input', async t => {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const entry = fileURLToPath(new URL('hosted-audit-contracts.mjs', import.meta.url));
  const env = {
    ...process.env,
    EVENT_NAME: 'push',
    AUDIT_CHECKOUT_SHA: execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
    }).trim(),
    AUDIT_CONTRACTS_ENABLED: 'true',
    AUDIT_VALIDATION_RESULT: 'success',
    AUDIT_MATRIX_RESULT: 'success',
    GITHUB_RUN_ID: '41',
    GITHUB_RUN_ATTEMPT: '1',
  };
  const run = (mode, input) => {
    const result = spawnSync(process.execPath, [entry, mode], {
      cwd: root,
      env,
      input,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      encoding: 'utf8',
      timeout: 5_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, result.stderr);
    return result;
  };
  const plan = run('plan');
  assert.equal(plan.status, 0, plan.stderr);
  const matrix = plan.stdout.match(/^matrix=(.+)$/mu);
  const digest = plan.stdout.match(/^digest=([a-f0-9]{64})$/mu);
  assert.ok(matrix && digest, plan.stdout);
  env.AUDIT_PLAN_DIGEST = digest[1];
  const ids = JSON.parse(matrix[1]);
  assert.ok(ids.length > 0);
  const jobs = ids.map((id, index) => ({
    id: index + 1,
    name: `Audit contract lanes / audit-contracts (${id})`,
    status: 'completed',
    conclusion: 'success',
    run_id: 41,
    run_attempt: 1,
    steps: [{ name: 'Run audit contract shard', status: 'completed', conclusion: 'success' }],
  }));

  const page = (entries, totalCount = jobs.length) => ({ total_count: totalCount, jobs: entries });
  const malformedShard = { ...jobs[0], steps: [null, ...jobs[0].steps] };
  for (const [name, input] of [
    ['missing input', undefined],
    ['empty input', ''],
    ['unparseable input', 'not-json'],
    ['valid empty pages', '[]'],
    ['GitHub API error page', JSON.stringify([{ message: 'Server Error' }])],
    ['partial transport result', JSON.stringify([page(jobs), { message: 'Server Error' }])],
    ['truncated page', JSON.stringify([page(jobs.slice(1))])],
    ['malformed job', JSON.stringify([page([null, ...jobs.slice(1)])])],
    ['malformed audit step', JSON.stringify([page([malformedShard, ...jobs.slice(1)])])],
    ['overlapping pages', JSON.stringify([page(jobs.slice(1)), page([jobs[1]])])],
  ]) {
    await t.test(name, () => {
      const result = run('verify', input);
      assert.equal(result.status, 75, result.stderr);
      assert.match(result.stderr, /Hosted audit failed: .*Rerun the audit job/u);
    });
  }
  const failedShard = { ...jobs[1], conclusion: 'failure' };
  for (const [name, entries] of [
    ['complete empty snapshot', []],
    ['complete snapshot missing a shard', jobs.slice(1)],
    [
      'failed shard after an earlier malformed step',
      [malformedShard, failedShard, ...jobs.slice(2)],
    ],
    ['missing shard after an earlier malformed step', [malformedShard, ...jobs.slice(2)]],
  ]) {
    await t.test(name, () => {
      const result = run('verify', JSON.stringify([page(entries, entries.length)]));
      assert.equal(result.status, 1, result.stderr);
      assert.match(result.stderr, /Contract job has no successful latest result/u);
    });
  }
  const passed = run('verify', JSON.stringify([page(jobs.slice(0, 1)), page(jobs.slice(1))]));
  assert.equal(passed.status, 0, passed.stderr);
});

test('required CI waits for planned contract jobs and still guards the heavy checks', () => {
  const names = verdict.steps.map(item => item.name);
  assert.equal(names.filter(name => name === 'Run Audits').length, 1);
  assert.ok(!names.includes('Run contract suite'));
  const index = names.indexOf('Run Audits');
  assert.equal(names[index - 1], 'Verify audit contract matrix');
  assert.equal(names[index - 2], 'Run lightweight governance audits');
  assert.ok(names.indexOf('Certify OD17 exact-head public shell') < index - 2);
  assert.ok(names.indexOf('Upload OD17 exact-head verdict') < index - 2);
  assert.equal(step.if, "env.AUDIT_CONTRACTS_ENABLED == 'true'");
  for (const [key, value] of Object.entries({
    EVENT_NAME: '${{ github.event_name }}',
    BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    PR_DRAFT: '${{ github.event.pull_request.draft }}',
  })) {
    assert.equal(audit.env[key], value, key);
    assert.equal(lanes.env[key], value, key);
  }
  assert.equal(audit.env.RUN_BROAD, caller.with['run-broad']);
  assert.equal(lanes.env.RUN_BROAD, '${{ inputs.run-broad }}');
  assert.doesNotMatch(step.run, /\$\{\{/u);
  assert.equal(step['continue-on-error'], undefined);
  assert.equal(audit['continue-on-error'], undefined);
  for (const [key, value] of Object.entries(ci.env)) {
    assert.equal(lanes.env[key], value, key);
  }
  assert.deepEqual(audit.needs, ['validation-surface', 'audit-contracts']);
  assert.equal(audit.if, 'always()');
  assert.equal(audit.steps[1].uses, './.github/actions/ci-audit-verdict');
  assert.equal(caller.uses, './.github/workflows/ci-audit-contracts.yml');
  const matrix = lanes.jobs['audit-contracts'];
  const planner = lanes.jobs['audit-contract-plan'];
  const verify = verdict.steps.find(item => item.name === 'Verify audit contract matrix');
  assert.equal(caller.with.enabled, '${{ ' + condition + ' }}');
  assert.equal(audit.env.AUDIT_CONTRACTS_ENABLED, caller.with.enabled);
  assert.equal(lanes.env.AUDIT_CONTRACTS_ENABLED, '${{ inputs.enabled }}');
  assert.equal(matrix.if, 'inputs.enabled');
  assert.equal(matrix.strategy['fail-fast'], false);
  assert.equal(
    matrix.strategy.matrix.shard,
    '${{ fromJSON(needs.audit-contract-plan.outputs.matrix) }}'
  );
  assert.equal(matrix['continue-on-error'], undefined);
  assert.equal(
    planner.steps.at(-1).run,
    'node scripts/ci/hosted-audit-contracts.mjs plan >> "$GITHUB_OUTPUT"'
  );
  assert.equal(matrix.steps.at(-1).name, 'Run audit contract shard');
  assert.equal(matrix.steps.at(-1).run, 'node scripts/ci/hosted-audit-contracts.mjs shard');
  assert.equal(verify['continue-on-error'], undefined);
  assert.equal(audit.env.AUDIT_CHECKOUT_SHA, caller.with['checkout-sha']);
  assert.equal(lanes.env.AUDIT_CHECKOUT_SHA, '${{ inputs.checkout-sha }}');
  assert.equal(audit.steps[0].with.ref, audit.env.AUDIT_CHECKOUT_SHA);
  assert.equal(planner.steps[0].with.ref, '${{ env.AUDIT_CHECKOUT_SHA }}');
  assert.equal(matrix.steps[0].with.ref, planner.steps[0].with.ref);
  assert.equal(audit.env.AUDIT_PLAN_DIGEST, '${{ needs.audit-contracts.outputs.digest }}');
  assert.equal(audit.env.AUDIT_MATRIX_RESULT, '${{ needs.audit-contracts.result }}');
  assert.equal(
    lanes.on.workflow_call.outputs.digest.value,
    '${{ jobs.audit-contract-plan.outputs.digest }}'
  );
  const commands = step.run
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'));
  assert.deepEqual(commands, [
    'if [[ "$RUN_BROAD" == "true" ]]; then',
    'node scripts/check-env-ci.mjs',
    'pnpm check:e2e-contracts',
    'pnpm check:tenant-guard',
    'pnpm check:architecture-boundaries',
    'pnpm lint:production-warnings',
    'pnpm purity:audit',
    'pnpm db:migrations:check-journal',
    'fi',
  ]);
});

function laneFor({ eventName = 'pull_request', draft, file, labels = [], action = 'synchronize' }) {
  const changedFiles = file ? [file] : [];
  const policyInput = { eventName, draft, labels, changedFiles, changedFilesComplete: true };
  const policy = evaluatePrGatePolicy(policyInput);
  const surface = evaluateValidationSurface(policyInput);
  const { runBroad } = evaluateExactHeadCertification({
    ...policyInput,
    action,
    policyShouldRun: surface.shouldRun,
    policyRunFull: policy.runFull,
    policyForceFull: policy.forceFull,
    policyReason: policy.reason,
    runAttempt: 1,
    sameRepository: true,
  });
  const values = new Map([
    ["github.event_name != 'pull_request'", eventName !== 'pull_request'],
    ['github.event.pull_request.draft == false', draft === false],
    ["needs.validation-surface.outputs.run_broad == 'true'", runBroad],
  ]);
  const clauses = condition.split(' || ');
  for (const clause of clauses) assert.ok(values.has(clause), clause);
  if (!clauses.some(clause => values.get(clause))) return { runBroad, lane: 'skipped' };

  const baseSha = 'a'.repeat(40);
  const headSha = 'b'.repeat(40);
  const diff = `M\0${file}\0`;
  const { lane } = selectContractSuite({
    eventName,
    baseSha,
    headSha,
    draft,
    parents: [baseSha, headSha],
    prDiff: diff,
    testedDiff: diff,
    baseHasRoots: true,
    testedHasRoots: true,
  });
  return { runBroad, lane };
}

test('ordinary drafts skip and policy-admitted drafts run the full lane', () => {
  const file = 'apps/web/src/view.tsx';
  assert.deepEqual(laneFor({ draft: true, file }), { runBroad: false, lane: 'skipped' });
  assert.deepEqual(laneFor({ draft: true, file: 'packages/domain-privacy/src/consent.ts' }), {
    runBroad: true,
    lane: 'full',
  });
  assert.deepEqual(laneFor({ draft: true, file, labels: ['full-gate'] }), {
    runBroad: true,
    lane: 'full',
  });
});

test('ready tooling and docs PRs get their lane even when broad audits are skipped', () => {
  assert.deepEqual(laneFor({ draft: false, file: 'scripts/ci/check.mjs' }), {
    runBroad: false,
    lane: 'full',
  });
  assert.deepEqual(laneFor({ draft: false, file: 'docs/guide.md' }), {
    runBroad: false,
    lane: 'product',
  });
});

test('main push filters and cancellation survive, and an admitted push uses the full lane', () => {
  assert.ok(ci.on.push.branches.includes('main'));
  assert.deepEqual(ci.on.push['paths-ignore'], ['docs/**', 'scripts/repo-size-budget.json']);
  assert.equal(ci.concurrency.group, 'ci-${{ github.ref }}');
  assert.equal(ci.concurrency['cancel-in-progress'], true);
  assert.deepEqual(laneFor({ eventName: 'push' }), { runBroad: true, lane: 'full' });
});

test('nightly runs the full suite on main with read-only checkout and no secrets', () => {
  const source = workflow('contracts-nightly.yml');
  const nightly = yaml.load(source);
  assert.deepEqual(nightly.on, { schedule: [{ cron: '0 3 * * *' }], workflow_dispatch: {} });
  assert.deepEqual(nightly.permissions, { contents: 'read' });
  assert.deepEqual(Object.keys(nightly.jobs), ['contracts']);
  const job = nightly.jobs.contracts;
  assert.equal(job.if, "github.ref == 'refs/heads/main'");
  assert.equal(job.permissions, undefined);
  assert.equal(job['continue-on-error'], undefined);
  const [checkout, setup, run] = job.steps;
  assert.equal(job.steps.length, 3);
  assert.match(checkout.uses, /^actions\/checkout@[0-9a-f]{40}$/u);
  assert.equal(
    checkout.uses,
    audit.steps.find(item => item.uses?.startsWith('actions/checkout@')).uses
  );
  // A checkout attached to a branch is refused by the QA contracts, so the commit is named. The job
  // condition above keeps it a commit of main.
  assert.deepEqual(checkout.with, {
    ref: '${{ github.sha }}',
    'fetch-depth': 0,
    'persist-credentials': false,
  });
  assert.deepEqual(setup, { uses: './.github/actions/setup' });
  assert.equal(run.run, 'pnpm test:ci:contracts:parallel');
  assert.equal(run.if, undefined);
  assert.equal(run['continue-on-error'], undefined);
  assert.doesNotMatch(source, /\bsecrets\b/iu);
  assert.equal(nightly.env, undefined);
  assert.equal(job.env, undefined);
  assert.ok(job.steps.every(item => item.env === undefined));
});
