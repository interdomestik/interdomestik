import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { listContractTestFiles, RETIRED_LEGACY_FILES } from '../contract-test-shards.mjs';
import { planHostedAudit } from '../hosted-audit-contracts.mjs';
import { selectedAuditContracts } from './audit-selection.mjs';
import { buildInventory, repoRoot, trackedTests } from './inventory.mjs';
import { scratch } from './inventory-fixture.mjs';
import { isContractTest, protectedLanes } from './protected-lanes.mjs';
import { requiredAuditMatrix } from './workflow-selectors.mjs';

const evidence = [
  '.github/workflows/ci.yml',
  '.github/workflows/ci-audit-contracts.yml',
  '.github/actions/ci-audit-verdict/action.yml',
  '.github/workflows/database-lanes.yml',
  'scripts/ci/db-lanes/inventory.mjs',
  'scripts/ci/contract-suite-surface.mjs',
  'scripts/ci/contract-suite-run.mjs',
  'scripts/ci/contract-tooling-only.json',
  'scripts/ci/hosted-audit-contracts.mjs',
  'package.json',
  'pnpm-lock.yaml',
];
const productPath = 'packages/database/change.txt';
const fullPath = 'scripts/change.txt';
const selector = 'scripts/ci/contract-suite-surface.mjs';

function auditFixture(t, prepareBase = () => {}) {
  const root = scratch(t);
  const git = (...args) =>
    execFileSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  function write(file, content) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  const copies = [
    ...evidence,
    'scripts/ci/contract-test-shards.mjs',
    'scripts/ci/contract-test-scratch.mjs',
    ...listContractTestFiles(repoRoot),
  ];
  for (const file of copies) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(join(repoRoot, file), join(root, file));
  }
  for (const file of ['apps/keep.txt', 'docs/keep.txt', productPath, fullPath]) write(file, 'base');
  prepareBase(write);
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Audit selection fixture');
  git('config', 'user.email', 'audit-fixture@example.invalid');
  git('add', '.');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');

  function merge(change, duringMerge) {
    git('checkout', '-q', '--detach', base);
    change();
    git('add', '-A');
    git('commit', '-qm', 'candidate change');
    const head = git('rev-parse', 'HEAD');
    git('checkout', '-q', '--detach', base);
    git('merge', '--no-ff', '--no-commit', head);
    if (duringMerge) {
      duringMerge();
      git('add', '-A');
    }
    git('commit', '-qm', 'tested merge');
    return {
      GITHUB_EVENT_NAME: 'pull_request',
      GITHUB_BASE_REF: 'main',
      GITHUB_HEAD_REF: 'candidate',
      GITHUB_SHA: git('rev-parse', 'HEAD'),
      BASE_SHA: base,
      HEAD_SHA: head,
      PR_DRAFT: 'false',
    };
  }
  return { root, git, write, merge };
}

test('static credit matches the required full and product plans for tracked database contracts', t => {
  const { root, write, merge } = auditFixture(t);
  const databaseContracts = trackedTests(repoRoot).filter(
    file => isContractTest(file) && !RETIRED_LEGACY_FILES.includes(file)
  );
  for (const [lane, path] of [
    ['full', fullPath],
    ['product', productPath],
  ]) {
    const env = merge(() => write(path, 'candidate'));
    const selected = new Set(selectedAuditContracts(root, env));
    const hosted = new Set(
      planHostedAudit({ selectLane: () => ({ lane }) }).jobs.flatMap(job => job.files)
    );
    assert.deepEqual(selected, hosted);
    const existing = protectedLanes(root, [], databaseContracts, () => {}, env);
    const inventory = buildInventory(databaseContracts, existing, []);
    for (const { file, lanes } of inventory) {
      assert.deepEqual(lanes, [hosted.has(file) ? 'audit/contracts' : 'advisory/contracts'], file);
    }
    const credited = inventory.filter(({ lanes }) => lanes.includes('audit/contracts')).length;
    const fallback = inventory.filter(({ lanes }) => lanes.includes('advisory/contracts')).length;
    assert.ok(credited > 0, lane);
    if (lane === 'full') assert.equal(fallback, 0);
    else assert.ok(fallback > 0, lane);
    t.diagnostic(`${lane}: ${credited} credited, ${fallback} fallback`);
  }
});

test('the workflow and selector are read from the event base, and only the tested PR qualifies', t => {
  const { root, write, merge } = auditFixture(t);
  const env = merge(() => write(productPath, 'candidate'));
  const expected = selectedAuditContracts(root, env);
  assert.ok(expected.length > 0);
  write(evidence[0], 'invalid working-tree workflow');
  write(selector, 'throw new Error("working-tree selector ran");');
  write('scripts/ci/contract-tooling-only.json', '{}');
  assert.deepEqual(selectedAuditContracts(root, env), expected);
  for (const change of [
    { GITHUB_EVENT_NAME: 'schedule' },
    { GITHUB_EVENT_NAME: 'workflow_dispatch' },
    { GITHUB_BASE_REF: 'another-base' },
    { GITHUB_HEAD_REF: 'codex/ida-t115-od17-performance-proof' },
    { GITHUB_SHA: env.HEAD_SHA },
    { HEAD_SHA: env.BASE_SHA },
    { BASE_SHA: undefined },
    { BASE_SHA: '0'.repeat(40) },
    { PR_DRAFT: 'true' },
    { PR_DRAFT: undefined },
  ])
    assert.deepEqual(
      selectedAuditContracts(root, { ...env, ...change }),
      [],
      JSON.stringify(change)
    );
});

test('evidence edits, renames and merge-only changes leave the full fallback', t => {
  const { root, git, write, merge } = auditFixture(t);
  for (const file of [...evidence, 'packages/database/package.json']) {
    const env = merge(() => write(file, 'changed evidence'));
    assert.deepEqual(selectedAuditContracts(root, env), [], file);
  }
  const renamed = merge(() => git('mv', selector, 'scripts/moved.mjs'));
  assert.deepEqual(selectedAuditContracts(root, renamed), []);
  const mergeOnly = merge(
    () => write(productPath, 'candidate'),
    () => write(selector, 'changed in merge')
  );
  assert.deepEqual(selectedAuditContracts(root, mergeOnly), []);
});

test('malformed base workflow data leaves all contracts in fallback', t => {
  const { root, write, merge } = auditFixture(t, write => write(evidence[1], 'jobs: ['));
  const env = merge(() => write(productPath, 'candidate'));
  assert.deepEqual(selectedAuditContracts(root, env), []);
});

test('unrecognized workflow wiring confers no audit credit', () => {
  const current = () =>
    evidence.slice(0, 3).map(path => yaml.load(readFileSync(join(repoRoot, path), 'utf8')));
  assert.equal(requiredAuditMatrix(...current()), true);
  for (const change of [
    ([ci]) => {
      ci.on.pull_request.paths = ['docs/**'];
    },
    ([ci]) => {
      ci.jobs['audit-contracts'].if = false;
    },
    ([ci]) => {
      ci.jobs.audit.needs = ['validation-surface'];
    },
    ([ci]) => {
      ci.jobs.audit.steps[1]['continue-on-error'] = true;
    },
    ([, reusable]) => {
      reusable.jobs['audit-contract-plan'].steps.at(-1).if = false;
    },
    ([, reusable]) => {
      reusable.jobs['audit-contracts'].strategy.matrix.exclude = [{ shard: 'core-1' }];
    },
    ([, reusable]) => {
      reusable.jobs['audit-contracts'].steps.at(-1).run = 'true';
    },
    ([, , verdict]) => {
      verdict.runs.steps.find(step => step.name === 'Verify audit contract matrix').run = 'true';
    },
    ([, , verdict]) => {
      const verify = verdict.runs.steps.find(step => step.name === 'Verify audit contract matrix');
      verify.env.AUDIT_CONTRACTS_ENABLED = 'false';
    },
  ]) {
    const documents = current();
    change(documents);
    assert.equal(requiredAuditMatrix(...documents), false);
  }
  assert.equal(requiredAuditMatrix(null, {}, {}), false);
});
