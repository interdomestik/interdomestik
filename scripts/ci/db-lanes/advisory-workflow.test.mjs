import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, matchesGlob } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { pg16EnvironmentKeys } from './inventory-fixture.mjs';
import { repoRoot } from './inventory.mjs';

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
      'drizzle/**',
      '**/drizzle/**',
      '**/*.rls.test.*',
      'scripts/ci/db-lanes/**',
      '.github/workflows/database-lanes.yml',
    ],
    types: ci.on.pull_request.types.filter(event => event !== 'converted_to_draft'),
  });
  assert.ok(lanes.on.pull_request.types.includes('ready_for_review'));
  assert.deepEqual(lanes.permissions, { contents: 'read' });
  const preflight = lanes.jobs['advisory-validation-surface'];
  assert.equal(preflight.steps[1].uses, './.github/actions/validation-surface');
  assert.equal(preflight.steps[0].with['persist-credentials'], false);
  assert.deepEqual(job.needs, ['advisory-validation-surface']);
  assert.equal(
    job.if,
    "(github.event_name == 'pull_request' && needs.advisory-validation-surface.outputs.run_broad == 'true') || (github.event_name == 'schedule' && github.ref == 'refs/heads/main') || github.event_name == 'workflow_dispatch'"
  );
  assert.equal(job['continue-on-error'], true);
  assert.equal(job.steps[0].with['persist-credentials'], false);
  assert.deepEqual(job.services.postgres, {
    ...ci.jobs['e2e-gate'].services.postgres,
    ports: ['127.0.0.1:5432:5432'],
  });
  const [databaseUrlKey] = pg16EnvironmentKeys;
  assert.equal(job.env[databaseUrlKey], ci.jobs['e2e-gate'].env[databaseUrlKey]);
  const [contract, inventory, unit, migration, pg16, summary] = job.steps.filter(step => step.run);
  assert.deepEqual(
    [contract.run, inventory.run, unit.run, migration.run],
    [
      'node --test scripts/ci/db-lanes/*.test.mjs',
      'node scripts/ci/db-lanes/inventory.mjs',
      'node scripts/ci/db-lanes/run.mjs unit',
      'pnpm db:migrate',
    ]
  );
  assert.match(pg16.run, /\nnode scripts\/ci\/db-lanes\/run\.mjs pg16\n$/u);
  for (const step of [migration, pg16, summary]) assert.equal(step.if, '${{ !cancelled() }}');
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
    group: 'database-lanes-${{ github.event.pull_request.number || github.ref }}',
    'cancel-in-progress': true,
  });
});

test('DB advisory path filters admit DB surfaces and refuse unrelated heavy runs', () => {
  const selected = files =>
    files.some(file => lanes.on.pull_request.paths.some(pattern => matchesGlob(file, pattern)));
  for (const file of [
    'packages/database/src/schema.ts',
    'drizzle/0121_example.sql',
    'packages/example/drizzle/0121_example.sql',
    'apps/web/src/actions/leads/example.rls.test.ts',
    'scripts/ci/db-lanes/inventory.mjs',
    '.github/workflows/database-lanes.yml',
  ])
    assert.equal(selected([file]), true, file);
  for (const file of [
    'docs/guides/database.md',
    'apps/web/src/components/footer.tsx',
    'pnpm-lock.yaml',
    'scripts/ci/contract-suite-run.mjs',
  ])
    assert.equal(selected([file]), false, file);
  assert.equal(selected(['docs/guide.md', 'packages/database/test/example.test.ts']), true);
});
