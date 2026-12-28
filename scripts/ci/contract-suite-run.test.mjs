import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { planHostedAudit, verifyHostedAuditJobs } from './hosted-audit-contracts.mjs';

import {
  GUARD_TRUST_SHARDS,
  RETIRED_LEGACY_FILES,
  RETIRED_LEGACY_TESTS,
  contractTestPlan,
} from './contract-test-shards.mjs';

const entry = 'scripts/ci/contract-suite-run.mjs';
const retained = 'scripts/ci/retained.test.mjs';
const skipped = GUARD_TRUST_SHARDS.candidate[0];
const extra = 'scripts/check-modularity-guard.test.mjs';
const coreCheck = 'scripts/ci/server-mutation-check.fixture.test.mjs';
const shards = ['core-a', 'core-b', 'core-checks', ...Object.keys(GUARD_TRUST_SHARDS)];
const passing = "import test from 'node:test';\ntest('passes', () => {});\n";
const failing =
  "import test from 'node:test';\ntest('fixture fails', () => { throw new Error('fixture failure'); });\n";

test('hosted matrix partitions the full and product contract file sets without overlap', () => {
  const { shards: original } = contractTestPlan();
  const lowered = new Set(
    JSON.parse(fs.readFileSync(new URL('contract-tooling-only.json', import.meta.url))).files
  );
  for (const lane of ['full', 'product']) {
    const wanted = Object.values(original)
      .flat()
      .filter(file => lane === 'full' || !lowered.has(file))
      .sort();
    const plan = planHostedAudit({ selectLane: () => ({ lane, reason: 'fixture' }) });
    assert.equal(plan.lane, lane);
    assert.ok(wanted.includes('scripts/ci/tenant-guard.a1-privacy-reset.test.mjs'));
    assert.deepEqual(plan.jobs.flatMap(job => job.files).sort(), wanted);
    assert.equal(new Set(wanted).size, wanted.length);
    assert.equal(new Set(plan.jobs.map(job => job.id)).size, plan.jobs.length);
    assert.ok(plan.jobs.every(job => job.files.length > 0));
    assert.deepEqual(
      plan.jobs.filter(job => job.id.startsWith('core-')).map(job => job.id),
      [
        'core-1',
        'core-2',
        'core-3',
        'core-4',
        'core-5',
        'core-checks-1',
        'core-checks-2',
        'core-checks-3',
      ]
    );
  }
});

test('audit verifies every expected matrix job by the latest run-specific result', () => {
  const ids = ['core-1', 'authority'];
  const job = (id, conclusion = 'success', run_attempt = 1) => ({
    name: `Audit contract lanes / audit-contracts (${id})`,
    status: 'completed',
    conclusion,
    run_id: 41,
    run_attempt,
    steps: [{ name: 'Run audit contract shard', status: 'completed', conclusion }],
  });
  const verify = (...jobs) => verifyHostedAuditJobs({ ids, jobs, runId: 41, attempt: 2 });
  assert.doesNotThrow(() => verify(job('core-1'), job('authority')));
  assert.doesNotThrow(() =>
    verify(job('core-1', 'failure'), job('core-1', 'success', 2), job('authority'))
  );
  for (const failure of ['failure', 'cancelled', 'skipped']) {
    assert.throws(
      () => verify(job('core-1'), job('authority'), job('authority', failure, 2)),
      /authority/u
    );
  }
  assert.throws(() => verify(job('core-1')), /authority/u);
  assert.throws(() => verify(job('core-1'), { ...job('authority'), run_id: 42 }), /authority/u);
  assert.throws(() => verify(job('core-1'), job('authority'), job('authority')), /authority/u);
  assert.throws(() => verify(job('core-1'), job('authority'), job('other')), /other/u);
  assert.throws(
    () => verify(job('core-1'), { ...job('authority'), steps: job('authority', 'skipped').steps }),
    /authority/u
  );
});

function fixture(t, { tests = {}, toolingOnly = [] } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'contract-run-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file, body) => {
    const target = path.join(root, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, body);
  };
  for (const name of [
    'contract-suite-run.mjs',
    'contract-suite-surface.mjs',
    'contract-test-shards.mjs',
    'contract-test-scratch.mjs',
  ]) {
    write(`scripts/ci/${name}`, fs.readFileSync(new URL(name, import.meta.url)));
  }
  for (const file of [retained, extra, coreCheck, ...Object.values(GUARD_TRUST_SHARDS).flat()]) {
    const retiredNames = RETIRED_LEGACY_TESTS[file] ?? [];
    const retired = retiredNames.map(
      name => `test(${JSON.stringify(name)}, () => { throw new Error('retired test ran'); });\n`
    );
    write(file, (tests[file] ?? passing) + retired.join(''));
  }
  for (const file of RETIRED_LEGACY_FILES) write(file, failing);
  const files =
    toolingOnly === 'all' ? Object.values(contractTestPlan(root).shards).flat() : toolingOnly;
  write(
    'scripts/ci/contract-tooling-only.json',
    JSON.stringify({ derivedOn: 'fixture', evidence: 'fixture', files })
  );

  const env = { ...process.env, EVENT_NAME: 'push', GITHUB_ACTIONS: 'false' };
  delete env.NODE_TEST_CONTEXT;
  const git = (...args) =>
    execFileSync(
      '/usr/bin/git',
      ['-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...args],
      {
        cwd: root,
        env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' },
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      }
    ).trim();

  function pullRequest(file = 'apps/a') {
    git('init', '--quiet', '--template=');
    for (const dir of ['apps', 'packages', 'docs', 'tools']) write(`${dir}/a`, 'base\n');
    git('add', 'apps', 'packages', 'docs', 'tools');
    const base = git('commit-tree', git('write-tree'), '-m', 'base');
    write(file, 'PR change\n');
    git('add', '--', file);
    const tree = git('write-tree');
    const head = git('commit-tree', tree, '-m', 'PR head', '-p', base);
    const merge = git('commit-tree', tree, '-m', 'merge', '-p', base, '-p', head);
    git('update-ref', 'HEAD', merge);
    Object.assign(env, {
      EVENT_NAME: 'pull_request',
      BASE_SHA: base,
      HEAD_SHA: head,
      PR_DRAFT: 'false',
    });
  }

  function run(args = [entry]) {
    const result = spawnSync(process.execPath, args, {
      cwd: root,
      env,
      encoding: 'utf8',
      timeout: 15_000,
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null, result.stderr);
    return { status: result.status, output: result.stdout + result.stderr };
  }
  return { root, env, pullRequest, run };
}

test('a push or tooling PR reaches every full shard through the audit entry point', t => {
  const suite = fixture(t, { toolingOnly: 'all' });
  for (const reason of ['non-pull-request', 'path-outside-product-roots']) {
    if (reason === 'path-outside-product-roots') suite.pullRequest('tools/a');
    const { status, output } = suite.run();
    assert.equal(status, 0, output);
    assert.ok(output.includes(`contract lane: full (${reason})`), output);
    for (const shard of shards) {
      assert.match(output, new RegExp(`contract shard ${shard}: [1-9]\\d* selected file`, 'u'));
      assert.ok(output.includes(`contract shard ${shard}: pass;`), output);
    }
  }
});

test('product skips only listed files and reports empty shards without starting them', t => {
  const suite = fixture(t, { tests: { [skipped]: failing }, toolingOnly: [skipped] });
  suite.pullRequest();
  const { status, output } = suite.run();
  assert.equal(status, 0, output);
  assert.match(output, /contract lane: product \(product-paths-only\)/u);
  assert.match(output, /contract shard candidate: 0 selected file\(s\)/u);
  assert.doesNotMatch(output, /contract shard candidate: (pass|FAIL)/u);
  assert.match(output, /contract shard core-a: pass; 1 file\(s\)/u);
  assert.match(output, /contract shard core-b: pass; 1 file\(s\)/u);
  assert.match(output, /contract shard core-checks: pass; 1 file\(s\)/u);
});

test('a failing retained file makes the product entry point exit 1', t => {
  const suite = fixture(t, { tests: { [retained]: failing } });
  suite.pullRequest();
  const { status, output } = suite.run();
  assert.equal(status, 1, output);
  assert.match(output, /contract lane: product/u);
  assert.match(output, /fixture failure/u);
  assert.match(output, /contract shard core-b: FAIL \(code=1/u);
});

test('a failing check in core-checks fails the product lane', t => {
  const suite = fixture(t, { tests: { [coreCheck]: failing } });
  suite.pullRequest();
  const { status, output } = suite.run();
  assert.equal(status, 1, output);
  assert.match(output, /contract lane: product/u);
  assert.match(output, /fixture failure/u);
  assert.match(output, /contract shard core-checks: FAIL \(code=1/u);
});

test('a selector exception runs the full suite and propagates a shard failure', t => {
  const suite = fixture(t, { tests: { [skipped]: failing }, toolingOnly: [skipped] });
  const { status, output } = suite.run([
    '--input-type=module',
    '--eval',
    `
    import { runContractSuite } from './${entry}';
    process.exitCode = await runContractSuite(() => { throw new Error('selector fixture threw'); });
  `,
  ]);
  assert.equal(status, 1, output);
  assert.match(output, /contract lane: full \(selector-error\)/u);
  assert.match(output, /contract shard candidate: FAIL \(code=1/u);
  for (const shard of shards.filter(name => name !== 'candidate')) {
    assert.ok(output.includes(`contract shard ${shard}: pass;`), output);
  }
});

test('an unknown lane runs and reports the full suite', t => {
  const suite = fixture(t, { tests: { [skipped]: failing }, toolingOnly: [skipped] });
  const { status, output } = suite.run([
    '--input-type=module',
    '--eval',
    `
    import { runContractSuite } from './${entry}';
    process.exitCode = await runContractSuite(() => ({ lane: 'partial', reason: 'fixture' }));
  `,
  ]);
  assert.equal(status, 1, output);
  assert.match(output, /contract lane: full \(unknown-lane\)/u);
  assert.doesNotMatch(output, /contract lane: partial/u);
  assert.match(output, /contract shard candidate: FAIL \(code=1/u);
});

test('zero selected product files fails before starting any shard', t => {
  const suite = fixture(t, { toolingOnly: 'all' });
  suite.pullRequest();
  const { status, output } = suite.run();
  assert.equal(status, 1, output);
  assert.match(output, /contract lane: product/u);
  for (const shard of shards) {
    assert.ok(output.includes(`contract shard ${shard}: 0 selected file(s)`), output);
  }
  assert.match(output, /product lane selected no test files/u);
  assert.doesNotMatch(output, /TAP version|--- shard/u);
});

test('an interrupted run exits 1', { timeout: 15_000 }, async t => {
  const { root, env } = fixture(t, {
    tests: {
      [retained]: `import test from 'node:test';
        import { writeFileSync } from 'node:fs';
        test('waits for interruption', async () => {
          writeFileSync('shard-started', '');
          await new Promise(resolve => setTimeout(resolve, 10_000));
        });`,
    },
  });
  const child = spawn(process.execPath, [entry], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  t.after(() => child.kill('SIGTERM'));
  const closed = once(child, 'close');
  let output = '';
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8').on('data', chunk => {
      output += chunk;
    });
  }
  const started = path.join(root, 'shard-started');
  const deadline = Date.now() + 5000;
  while (!fs.existsSync(started) && child.exitCode === null && Date.now() < deadline)
    await delay(20);
  assert.ok(fs.existsSync(started), output);
  assert.ok(child.kill('SIGTERM'));
  assert.deepEqual(await closed, [1, null], output);
  assert.match(output, /contract shard core-b: FAIL/u);
});
