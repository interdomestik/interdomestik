import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import yaml from 'js-yaml';
import { pgEnvironmentKeys } from './inventory-fixture.mjs';
import { repoRoot } from './inventory.mjs';

const readYaml = file => yaml.load(readFileSync(join(repoRoot, file), 'utf8'));
const workflow = name => readYaml(`.github/workflows/${name}.yml`);
const ci = workflow('ci');
const lanes = workflow('database-lanes');
const job = lanes.jobs['database-lanes-advisory'];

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
  assert.deepEqual(
    [pg.run, combined.run, summary.run],
    ['pg', 'unit', 'summary'].map(step => `source scripts/ci/db-lanes/advisory-steps.sh ${step}`)
  );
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
        cwd: repoRoot,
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
