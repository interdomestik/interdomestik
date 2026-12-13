import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import {
  listContractTestFiles,
  RETIRED_LEGACY_FILES,
  RETIRED_LEGACY_TESTS,
} from '../contract-test-shards.mjs';
import { planHostedAudit } from '../hosted-audit-contracts.mjs';
import { selectedAuditContracts } from './audit-selection.mjs';
import { buildInventory, readExclusions, repoRoot, trackedTests } from './inventory.mjs';
import {
  copyLaneRunner,
  fixtureEnvironment,
  fixtureSource,
  runNodeFixture,
  scratch,
} from './inventory-fixture.mjs';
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
const databaseContracts = trackedTests(repoRoot).filter(
  file => isContractTest(file) && !RETIRED_LEGACY_FILES.includes(file)
);

function auditFixture(t, prepareBase = () => {}) {
  const root = scratch(t);
  const git = (...args) =>
    execFileSync('/usr/bin/git', ['-c', 'core.hooksPath=/dev/null', ...args], {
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

test('inventory and prepush use PR identity and inventory falls back when checked-out CI is unusable', t => {
  const directory = 'scripts/ci/db-lanes';
  const exclusionsPath = `${directory}/exclusions.json`;
  const copiedContracts = new Set(listContractTestFiles(repoRoot));
  const exclusions = readExclusions(join(repoRoot, exclusionsPath)).filter(({ file }) =>
    copiedContracts.has(file)
  );
  const { root, write, merge } = auditFixture(t, write => {
    const staff = 'scripts/run-staff-detail-rls.mjs';
    write(staff, readFileSync(join(repoRoot, staff)));
    // The pool inventory reads the RLS selectors even in this unit-only fixture.
    for (const name of ['database', 'domain-claims', 'domain-membership-billing', 'domain-users']) {
      const file = `packages/${name}/package.json`;
      const { scripts } = JSON.parse(readFileSync(join(repoRoot, file), 'utf8'));
      write(file, JSON.stringify({ scripts: { 'test:rls': scripts['test:rls'] } }));
    }
    write(exclusionsPath, JSON.stringify(exclusions));
    write('packages/database/test/fixture.test.ts', fixtureSource('contract-passing-case'));
    // Preserve database discovery and retirement markers without running the real contract shards.
    for (const file of databaseContracts) {
      const retired = (RETIRED_LEGACY_TESTS[file] ?? [])
        .map(name => `test(${JSON.stringify(name)}, () => {});`)
        .join('\n');
      write(file, `import test from 'node:test';\nvoid process.env;\n${retired}`);
    }
  });
  const env = fixtureEnvironment({ CI: 'true', ...merge(() => write(fullPath, 'candidate')) });
  symlinkSync(join(repoRoot, 'node_modules'), join(root, 'node_modules'));
  copyLaneRunner(root);

  const run = (script, ...args) =>
    runNodeFixture([`${directory}/${script}.mjs`, ...args], root, env);
  function checkInventory(lane) {
    const result = run('inventory');
    assert.equal(result.status, 0, result.stderr);
    const rows = JSON.parse(result.stdout).filter(row => databaseContracts.includes(row.file));
    assert.equal(rows.length, databaseContracts.length);
    for (const row of rows) assert.deepEqual(row.lanes, [lane], row.file);
  }

  checkInventory('audit/contracts');
  const prepush = run('run', 'unit');
  assert.equal(prepush.status, 0, prepush.stdout + prepush.stderr);

  const workflow = join(root, evidence[0]);
  const original = readFileSync(workflow, 'utf8');
  const lines = original.split('\n');
  const validationJob = lines.indexOf('  validation-surface:');
  assert.ok(validationJob > 0);
  const truncated = `${lines.slice(0, validationJob + 1).join('\n')}\n`;
  const nullJob = original.replace(/^jobs:\n/mu, 'jobs:\n  unused: null\n');
  for (const source of [truncated, nullJob, 'jobs: [', 'jobs: []', '']) {
    writeFileSync(workflow, source);
    checkInventory('advisory/contracts');
  }
  writeFileSync(workflow, original);

  for (const file of evidence.slice(0, 3)) {
    const path = join(root, file);
    const contents = readFileSync(path, 'utf8');
    writeFileSync(path, `${contents}# Byte difference only\n`);
    checkInventory('advisory/contracts');
    rmSync(path);
    checkInventory('advisory/contracts');
    mkdirSync(path);
    checkInventory('advisory/contracts');
    rmSync(path, { recursive: true });
    writeFileSync(path, contents);
  }
  checkInventory('audit/contracts');
  t.diagnostic(`unusable checkout: 0 credited, ${databaseContracts.length} fallback`);
});

test('a null job leaves all contracts in fallback even if the checkout matches the base', t => {
  for (const file of evidence.slice(0, 2)) {
    const source = readFileSync(join(repoRoot, file), 'utf8');
    const nullJob = source.replace(/^jobs:\n/mu, 'jobs:\n  unused: null\n');
    const { root, write, merge } = auditFixture(t, write => write(file, nullJob));
    const env = merge(() => write(fullPath, 'candidate'));
    const existing = protectedLanes(root, [], databaseContracts, () => {}, env);
    const inventory = buildInventory(databaseContracts, existing, []);
    assert.deepEqual(
      new Set(inventory.flatMap(row => row.lanes)),
      new Set(['advisory/contracts']),
      file
    );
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
