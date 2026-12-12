import { playwrightGateFiles } from './playwright-gate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import yaml from 'js-yaml';
import { pgEnvironmentKeys } from './inventory-fixture.mjs';
import { readExclusions, repoRoot, trackedTests } from './inventory.mjs';
import { contractTestPlan } from '../contract-test-shards.mjs';

const readYaml = file => yaml.load(readFileSync(join(repoRoot, file), 'utf8'));
const workflow = name => readYaml(`.github/workflows/${name}.yml`);
const ci = workflow('ci');
const lanes = workflow('database-lanes');
const job = lanes.jobs['database-lanes-advisory'];

test('the path-scoped workflow keeps database lane execution independent of protected CI', () => {
  assert.deepEqual(Object.keys(lanes.on), ['pull_request', 'schedule', 'workflow_dispatch']);
  assert.ok(ci.on.pull_request.types.includes('converted_to_draft'));
  assert.deepEqual(lanes.on.pull_request, {
    ...ci.on.pull_request,
    paths: [
      'packages/database/**',
      'apps/web/src/**',
      'apps/web/vitest.config.ts',
      'packages/domain-*/**',
      'package.json',
      'pnpm-lock.yaml',
      'drizzle/**',
      '**/drizzle/**',
      '**/*.rls.test.*',
      'scripts/ci/db-lanes/**',
      '.github/workflows/database-lanes.yml',
      '.github/workflows/ci.yml',
      'scripts/run-staff-detail-rls.mjs',
    ],
    types: ci.on.pull_request.types.filter(event => event !== 'converted_to_draft'),
  });
  assert.ok(lanes.on.pull_request.types.includes('ready_for_review'));
  assert.deepEqual(lanes.permissions, { contents: 'read' });
  const preflight = lanes.jobs['advisory-validation-surface'];
  assert.equal(preflight.steps[1].uses, './.github/actions/validation-surface');
  assert.equal(preflight.steps[0].with['persist-credentials'], false);
  assert.deepEqual(job.needs, ['advisory-validation-surface']);
  assert.equal(preflight.if, "github.event_name == 'pull_request'");
  assert.match(job.if, /^!cancelled\(\)/u);
  assert.equal(job['continue-on-error'], true);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.deepEqual(job.services.postgres, {
    ...ci.jobs['e2e-gate'].services.postgres,
    ports: ['127.0.0.1:5432:5432'],
  });
  const [databaseUrlKey] = pgEnvironmentKeys;
  assert.equal(job.env[databaseUrlKey], ci.jobs['e2e-gate'].env[databaseUrlKey]);
  const [contract, combined, migration, pg, summary] = job.steps.filter(step => step.run);
  assert.deepEqual(
    [contract.run, migration.run],
    ['node --test scripts/ci/db-lanes/*.test.mjs', 'pnpm db:migrate']
  );
  assert.match(
    combined.run,
    /if node scripts\/ci\/db-lanes\/inventory\.mjs; then[\s\S]+if node scripts\/ci\/db-lanes\/run\.mjs unit;/u
  );
  assert.match(pg.run, /\nnode scripts\/ci\/db-lanes\/run\.mjs pg\n$/u);
  for (const step of [migration, pg, summary]) assert.equal(step.if, '${{ !cancelled() }}');
  assert.ok(job.steps.every(step => !Object.hasOwn(step, 'continue-on-error')));
  const protectedJobs = [ci.jobs, workflow('ci-audit-contracts').jobs].flatMap(Object.entries);
  const callsAdvisory = step => step.run?.includes('scripts/ci/db-lanes/');
  for (const [name, existing] of protectedJobs) {
    assert.notEqual(name, 'database-lanes-advisory');
    assert.ok(![existing.needs].flat().includes('database-lanes-advisory'), name);
    if (existing.uses === './.github/workflows/ci-audit-contracts.yml') continue;
    assert.ok(!existing.steps.some(callsAdvisory), name);
  }
  const verdict = readYaml('.github/actions/ci-audit-verdict/action.yml');
  assert.ok(!verdict.runs.steps.some(callsAdvisory));
});

test('DB advisory preserves nightly main and manual diagnosis with per-PR cancellation', () => {
  assert.deepEqual(lanes.on.schedule, [{ cron: '23 2 * * *' }]);
  assert.equal(lanes.on.workflow_dispatch, null);
  assert.deepEqual(lanes.concurrency, {
    group:
      'database-lanes-${{ github.event_name }}-${{ github.event.pull_request.number || github.run_id }}',
    'cancel-in-progress': true,
  });
});

test('DB advisory path filters admit DB surfaces and refuse unrelated heavy runs', () => {
  const selected = files =>
    files.some(file => lanes.on.pull_request.paths.some(pattern => matchesGlob(file, pattern)));
  for (const file of [
    'packages/database/src/schema.ts',
    'apps/web/src/actions/example.wrapper.test.ts',
    'apps/web/vitest.config.ts',
    'packages/domain-claims/src/example.ts',
    'package.json',
    'pnpm-lock.yaml',
    'drizzle/0121_example.sql',
    'packages/example/drizzle/0121_example.sql',
    'apps/web/src/actions/leads/example.rls.test.ts',
    'scripts/ci/db-lanes/inventory.mjs',
    '.github/workflows/database-lanes.yml',
    '.github/workflows/ci.yml',
    'scripts/run-staff-detail-rls.mjs',
  ])
    assert.equal(selected([file]), true, file);
  for (const file of [
    'docs/guides/database.md',
    'apps/web/messages/en.json',
    'apps/web/public/logo.svg',
    'scripts/ci/contract-suite-run.mjs',
  ])
    assert.equal(selected([file]), false, file);
  assert.equal(selected(['docs/guide.md', 'packages/database/test/example.test.ts']), true);
});

function evaluateJob({
  event,
  result = 'skipped',
  broad = '',
  ref = 'refs/heads/main',
  repository = 'interdomestik/interdomestik',
  cancelled = false,
}) {
  const expression = job.if.replaceAll(
    'needs.advisory-validation-surface',
    "needs['advisory-validation-surface']"
  );
  // Actions implicitly adds success() unless an explicit status function is present.
  if (!/\b(?:always|cancelled|failure|success)\(/u.test(expression) && result !== 'success')
    return false;
  return runInNewContext(expression, {
    github: { event_name: event, ref, repository },
    needs: { 'advisory-validation-surface': { result, outputs: { run_broad: broad } } },
    cancelled: () => cancelled,
  });
}

test('nightly and manual run with skipped PR preflight only on canonical main', () => {
  for (const event of ['schedule', 'workflow_dispatch']) {
    assert.equal(evaluateJob({ event }), true, event);
    assert.equal(evaluateJob({ event, ref: 'refs/heads/untrusted' }), false);
    assert.equal(evaluateJob({ event, repository: 'someone/fork' }), false);
    assert.equal(evaluateJob({ event, cancelled: true }), false);
  }
});

test('PR advisory still requires successful exact admission and cancellation is respected', () => {
  const event = 'pull_request';
  assert.equal(evaluateJob({ event, result: 'success', broad: 'true' }), true);
  for (const result of ['failure', 'cancelled', 'skipped', '']) {
    assert.equal(evaluateJob({ event, result, broad: 'true' }), false, result);
  }
  for (const broad of ['false', '', 'invalid']) {
    assert.equal(evaluateJob({ event, result: 'success', broad }), false, broad);
  }
  assert.equal(evaluateJob({ event, result: 'success', broad: 'true', cancelled: true }), false);
  assert.equal(evaluateJob({ event: 'push', result: 'success', broad: 'true' }), false);
});

test('only reruns of the same PR share a cancellation group', () => {
  const group = (event, pr, run) =>
    lanes.concurrency.group.replace(/\$\{\{ (.*?) \}\}/gu, (_, expression) =>
      String(
        runInNewContext(expression, {
          github: { event_name: event, event: { pull_request: { number: pr } }, run_id: run },
        })
      )
    );
  assert.equal(group('pull_request', 12, 100), group('pull_request', 12, 101));
  assert.notEqual(group('pull_request', 12, 100), group('pull_request', 13, 101));
  assert.notEqual(group('schedule', undefined, 100), group('workflow_dispatch', undefined, 100));
  assert.notEqual(
    group('workflow_dispatch', undefined, 100),
    group('workflow_dispatch', undefined, 101)
  );
  assert.notEqual(group('schedule', undefined, 100), group('schedule', undefined, 101));
});

test('every potential advisory candidate retains a per-PR proof or advisory path', () => {
  const exclusions = new Set(
    readExclusions(join(repoRoot, 'scripts/ci/db-lanes/exclusions.json')).map(entry => entry.file)
  );
  const contracts = new Set(Object.values(contractTestPlan(repoRoot).shards).flat());
  const command = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).scripts[
    'test:release-gate'
  ];
  const [runner, mode, ...files] = command.split(' ');
  const release = new Set(
    runner === 'tsx' &&
      mode === '--test' &&
      files.every(file => /^scripts\/release-gate\/[\w.-]+\.test\.ts$/u.test(file))
      ? files
      : []
  );
  assert.ok(release.size > 0);
  const candidates = trackedTests(repoRoot, exclusions);
  const browser = new Set(playwrightGateFiles(repoRoot, candidates));
  const covered = file =>
    browser.has(file) ||
    exclusions.has(file) ||
    contracts.has(file) ||
    release.has(file) ||
    lanes.on.pull_request.paths.some(pattern => matchesGlob(file, pattern));
  assert.equal(covered('scripts/release-gate/future-unlisted.test.ts'), false);
  assert.equal(release.has('scripts/release-gate/env-log-redaction.test.ts'), true);
  assert.ok(candidates.length > 0);
  for (const file of candidates) {
    assert.ok(covered(file), file);
  }
});

test('consolidated inventory and unit preserve order and independent refusal outcomes', t => {
  const root = mkdtempSync(join(tmpdir(), 'db-advisory-combined-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const step = job.steps.find(candidate => candidate.id === 'database_unit');
  assert.ok(step);
  for (const [inventory, unit, expected, expectedUnit] of [
    [0, 0, 0, 'success'],
    [1, 0, 1, 'skipped'],
    [0, 1, 1, 'failure'],
  ]) {
    const output = join(root, 'outputs'),
      calls = join(root, 'calls');
    writeFileSync(output, '');
    writeFileSync(calls, '');
    const run = spawnSync(
      'bash',
      [
        '-e',
        '-o',
        'pipefail',
        '-c',
        `
      node() {
        echo "$*" >> "$CALLS"
        if [[ "$*" == scripts/ci/db-lanes/inventory.mjs ]]; then return "$INVENTORY_EXIT"; fi
        if [[ "$*" == 'scripts/ci/db-lanes/run.mjs unit' ]]; then return "$UNIT_EXIT"; fi
        return 99
      }
      ${step.run}`,
      ],
      {
        env: {
          GITHUB_OUTPUT: output,
          CALLS: calls,
          INVENTORY_EXIT: String(inventory),
          UNIT_EXIT: String(unit),
        },
        encoding: 'utf8',
      }
    );
    assert.equal(run.status, expected, run.stderr);
    assert.equal(
      readFileSync(output, 'utf8'),
      `inventory=${inventory ? 'failure' : 'success'}\nunit=${expectedUnit}\n`
    );
    assert.equal(
      readFileSync(calls, 'utf8'),
      'scripts/ci/db-lanes/inventory.mjs\n' +
        (inventory ? '' : 'scripts/ci/db-lanes/run.mjs unit\n')
    );
  }
});
