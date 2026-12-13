import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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
const tracked = new Set(
  execFileSync('/usr/bin/git', ['ls-files', '-z'], { cwd: repoRoot, encoding: 'utf8' }).split('\0')
);
const triggersAdvisory = file =>
  lanes.on.pull_request.paths.reduce((selected, pattern) => {
    const excluded = pattern.startsWith('!');
    const glob = (excluded ? pattern.slice(1) : pattern)
      .replaceAll(String.raw`\[`, '[[]')
      .replaceAll(String.raw`\]`, '[]]');
    return matchesGlob(file, glob) ? !excluded : selected;
  }, false);

test('the path-scoped workflow keeps database lane execution independent of protected CI', () => {
  assert.deepEqual(Object.keys(lanes.on), ['pull_request', 'schedule', 'workflow_dispatch']);
  assert.ok(ci.on.pull_request.types.includes('converted_to_draft'));
  assert.deepEqual(lanes.on.pull_request.branches, ci.on.pull_request.branches);
  assert.deepEqual(
    lanes.on.pull_request.types,
    ci.on.pull_request.types.filter(event => event !== 'converted_to_draft')
  );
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
  const [contract, migration, pg, combined, summary] = job.steps.filter(step => step.run);
  assert.deepEqual(
    [contract.run, migration.run],
    ['node --test scripts/ci/db-lanes/*.test.mjs', 'pnpm db:migrate']
  );
  assert.match(
    combined.run,
    /if node scripts\/ci\/db-lanes\/inventory\.mjs; then[\s\S]+if node scripts\/ci\/db-lanes\/run\.mjs unit;/u
  );
  assert.match(pg.run, /\nnode scripts\/ci\/db-lanes\/run\.mjs pg\n$/u);
  assert.deepEqual(combined.env, {
    BASE_SHA: '${{ github.event.pull_request.base.sha }}',
    HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    PR_DRAFT: '${{ github.event.pull_request.draft }}',
  });
  for (const step of [migration, pg, combined, summary])
    assert.equal(step.if, '${{ !cancelled() }}');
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
  const selected = files => files.some(triggersAdvisory);
  for (const file of [
    'packages/database/src/schema.ts',
    'packages/shared-auth/src/auth.ts',
    'packages/domain-claims/src/example.ts',
    'apps/web/src/proxy.ts',
    'apps/web/src/lib/tenant/tenant-request.ts',
    'apps/web/src/actions/example.wrapper.test.ts',
    'apps/web/src/app/[locale]/(agent)/agent/crm/page.tsx',
    'apps/web/src/app/api/documents/[id]/route.ts',
    'apps/web/src/features/claims/components/SharedEvidenceUploadDialog.tsx',
    'apps/web/src/features/admin/dashboard-v2/components/AdminDashboardV2Page.tsx',
    'apps/web/src/features/claims/components/server/authorize.ts',
    'apps/web/src/components/example/permission.fixture.ts',
    'apps/web/src/components/example/Widget.test-support.tsx',
    'apps/web/src/test/database.ts',
    'apps/web/e2e/fixtures/database.ts',
    'apps/web/next.config.ts',
    'apps/web/vitest.config.ts',
    'package.json',
    'packages/shared-utils/package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.nvmrc',
    'drizzle/0121_example.sql',
    'packages/example/drizzle/0121_example.sql',
    'supabase/migrations/20260101000000_example.sql',
    'apps/web/src/actions/leads/example.rls.test.ts',
    'scripts/ci/db-lanes/inventory.mjs',
    'scripts/ci/contract-suite-run.mjs',
    'scripts/e2e-runtime-role.mjs',
    '.github/workflows/database-lanes.yml',
    '.github/workflows/ci.yml',
    '.github/workflows/ci-audit-contracts.yml',
    'scripts/run-staff-detail-rls.mjs',
  ])
    assert.equal(selected([file]), true, file);
  for (const file of [
    'README.md',
    'docs/guides/database.md',
    'packages/database/MODULE.md',
    'packages/domain-claims/MODULE.md',
    'apps/web/src/lib/tenant/README.md',
    'scripts/ci/db-lanes/MODULE.md',
    'apps/web/src/messages/en.json',
    'apps/web/src/messages/en/dashboard.json',
    'apps/web/src/components/ui/button.tsx',
    'apps/web/src/features/claims/tracking/components/ClaimStatusBadge.tsx',
    'apps/web/src/app/[locale]/components/home/header.tsx',
    'apps/web/src/app/globals.css',
    'apps/web/src/features/claims/hooks/use-preview.ts',
    'apps/web/public/logo.svg',
  ])
    assert.equal(selected([file]), false, file);
  assert.equal(selected(['docs/guide.md', 'packages/database/test/example.test.ts']), true);
  assert.equal(
    selected(['packages/database/MODULE.md', 'apps/web/src/components/ui/button.tsx']),
    false
  );
  assert.equal(selected(['apps/web/src/messages/en/dashboard.json', 'pnpm-lock.yaml']), true);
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

test('tracked claim timelines, role CLI and pooler fixture trigger advisory, while sponsor UI does not', () => {
  for (const [file, selected] of [
    ['apps/web/src/features/admin/claims/components/detail/ClaimOpsTimelineSection.tsx', true],
    ['apps/web/src/features/claims/timeline/components/ClaimTimelineSection.tsx', true],
    ['scripts/e2e-runtime-role-cli.mjs', true],
    ['scripts/ci/tests/fixtures/pooler-transition/db.ts.txt', true],
    ['apps/web/src/app/[locale]/(agent)/agent/sponsors/loading.tsx', false],
    ['apps/web/src/features/sponsors/route-state.tsx', false],
  ]) {
    assert.ok(tracked.has(file), file);
    assert.equal(triggersAdvisory(file), selected, file);
  }
});

test('tracked runtime reads, grant scripts and fixture naming variants trigger DB advisory', () => {
  for (const file of [
    'apps/web/src/features/agent/dashboard/components/agent-dashboard-v2-reads.ts',
    'apps/web/src/components/dashboard/member-dashboard-view/data.ts',
    'scripts/e2e-runtime-role-grants.mjs',
    'scripts/ci/tenant-guard/rules-lifetime.mjs',
    'apps/web/src/features/admin/claims/components/detail/claim-ops-detail.test-fixture.ts',
    'apps/web/src/app/[locale]/components/home/claim-pack-result.test-fixtures.ts',
    'apps/web/src/app/[locale]/(staff)/staff/claims/staff-claims-controls.fixtures.tsx',
    'apps/web/e2e-mac/closed-services.setup.fixture.ts',
  ]) {
    assert.ok(tracked.has(file), file);
    assert.equal(triggersAdvisory(file), true, file);
  }
});

test('tracked staff and admin sponsor loading skeletons do not trigger DB advisory', () => {
  for (const file of [
    'apps/web/src/app/[locale]/(staff)/staff/sponsors/loading.tsx',
    'apps/web/src/app/[locale]/admin/sponsors/loading.tsx',
  ]) {
    assert.ok(tracked.has(file), file);
    assert.equal(triggersAdvisory(file), false, file);
  }
});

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
  const covered = file =>
    exclusions.has(file) || contracts.has(file) || release.has(file) || triggersAdvisory(file);
  assert.equal(covered('scripts/release-gate/future-unlisted.test.ts'), false);
  assert.equal(release.has('scripts/release-gate/env-log-redaction.test.ts'), true);
  const candidates = trackedTests(repoRoot, exclusions);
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
      '/bin/bash',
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
