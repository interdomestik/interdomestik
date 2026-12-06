import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import yaml from 'js-yaml';
import {
  GUARD_TRUST_SHARDS,
  RETIRED_LEGACY_FILES,
  RETIRED_LEGACY_TESTS,
} from '../contract-test-shards.mjs';
import {
  copyLaneRunner,
  copyProtectedSelectors,
  fixtureSource,
  inventoryFixture,
  runNodeFixture,
  scratch,
  updateWorkflow,
} from './inventory-fixture.mjs';
import { buildInventory, repoRoot, repositoryInventory } from './inventory.mjs';
import { protectedLanes } from './protected-lanes.mjs';

const readYaml = file => yaml.load(readFileSync(join(repoRoot, file), 'utf8'));
const workflow = name => readYaml(`.github/workflows/${name}.yml`);
const lanes = workflow('database-lanes');
const job = lanes.jobs['database-lanes-advisory'];

test('PG16 refuses to run without a successful journal build', () => {
  const step = job.steps.find(candidate => candidate.id === 'pg16');
  assert.equal(step.env.MIGRATION_OUTCOME, '${{ steps.migration.outcome }}');
  for (const outcome of ['failure', 'skipped', '']) {
    const run = spawnSync('bash', ['-ec', step.run], {
      env: { MIGRATION_OUTCOME: outcome },
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /PG16 tests require a successful journal build/u);
  }
});

test('the advisory execution job checks out the history required by the contract fixtures', () => {
  const checkout = job.steps.find(step => step.uses?.startsWith('actions/checkout@'));
  assert.equal(checkout.with['fetch-depth'], 0);
});

test('the advisory summary reports each execution and fails on failed or missing lanes', t => {
  const scratch = mkdtempSync(join(tmpdir(), 'db-lane-summary-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const summary = job.steps.at(-1);
  const success = { GITHUB_STEP_SUMMARY: join(scratch, 'summary') };
  for (const id of ['contract', 'inventory', 'unit', 'migration', 'pg16']) {
    const key = `${id.toUpperCase()}_OUTCOME`;
    const expected = ['inventory', 'unit'].includes(id)
      ? `\${{ steps.database_unit.outcome == 'skipped' && 'skipped' || steps.database_unit.outputs.${id} }}`
      : `\${{ steps.${id}.outcome }}`;
    assert.equal(summary.env[key], expected);
    success[key] = 'success';
  }
  for (const [changes, status, expected] of [
    [{}, 0, /UNIT: success/u],
    [{ UNIT_OUTCOME: 'failure' }, 1, /UNIT: failure/u],
    [{ PG16_OUTCOME: 'failure' }, 1, /PG16: failure/u],
    [{ PG16_OUTCOME: 'skipped' }, 1, /PG16: skipped/u],
    [{ PG16_OUTCOME: '' }, 1, /PG16: missing/u],
  ]) {
    const run = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summary.run], {
      env: { ...success, ...changes },
      encoding: 'utf8',
    });
    assert.equal(run.status, status);
    assert.match(run.stdout, expected);
  }
  for (const [outcome, outputs, inventory, unit] of [
    ['skipped', {}, 'skipped', 'skipped'],
    ['failure', {}, '', ''],
    ['success', {}, '', ''],
    ['failure', { inventory: 'success' }, 'success', ''],
  ]) {
    const steps = { database_unit: { outcome, outputs } };
    const resolve = key =>
      String(runInNewContext(summary.env[key].slice(3, -2).trim(), { steps }) ?? '');
    const selected = {
      INVENTORY_OUTCOME: resolve('INVENTORY_OUTCOME'),
      UNIT_OUTCOME: resolve('UNIT_OUTCOME'),
    };
    assert.deepEqual(selected, { INVENTORY_OUTCOME: inventory, UNIT_OUTCOME: unit });
    const run = spawnSync('bash', ['-e', '-o', 'pipefail', '-c', summary.run], {
      env: { ...success, ...selected },
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.ok(run.stdout.includes(`INVENTORY: ${inventory || 'missing'}`), run.stdout);
    assert.ok(run.stdout.includes(`UNIT: ${unit || 'missing'}`), run.stdout);
  }
});

const toolingOnly = 'scripts/ci/db-access-closed-data-source.test.mjs';
const everyMode = 'scripts/ci/contract-always.test.mjs';
const release = 'scripts/release-gate/env-log-redaction.test.ts';
const environmentReference = fixtureSource('environment-reference');

function contractFixture(t, extra = [], options) {
  const planFiles = [...Object.values(GUARD_TRUST_SHARDS).flat(), ...RETIRED_LEGACY_FILES];
  return inventoryFixture(
    t,
    [
      ...planFiles.map(file => [
        file,
        (RETIRED_LEGACY_TESTS[file] ?? [])
          .map(name => `test(${JSON.stringify(name)}, () => {});`)
          .join('\n'),
      ]),
      [toolingOnly, environmentReference],
      [everyMode, environmentReference],
      [release, environmentReference],
      ['scripts/ci/contract-tooling-only.json', JSON.stringify({ files: [toolingOnly] })],
      ['scripts/check-modularity-guard.test.mjs', ''],
      ...extra,
    ],
    options
  );
}

test('advisory unit fails for each selected contract with zero executed cases', t => {
  const legacy = 'scripts/ci/db-access-guard.test.mjs';
  const sibling = 'scripts/ci/contract-sibling.test.mjs';
  const passing = fixtureSource('contract-passing-case');
  const root = contractFixture(t, [
    [everyMode, fixtureSource('contract-skipped-case')],
    [toolingOnly, environmentReference],
    [sibling, passing],
    [release, passing],
    ['packages/database/test/fixture.test.ts', passing],
    [
      legacy,
      `${passing}\n${RETIRED_LEGACY_TESTS[legacy]
        .map(
          name => `test(${JSON.stringify(name)}, () => { throw new Error('retired test ran'); });`
        )
        .join('\n')}`,
    ],
  ]);
  copyLaneRunner(root);
  const directory = 'scripts/ci/db-lanes';
  const run = () => runNodeFixture([`${directory}/run.mjs`, 'unit'], root);

  const zero = run();
  const output = zero.stdout + zero.stderr;
  assert.equal(zero.status, 1, output);
  assert.ok(output.includes(`no executed cases: ${everyMode}`), output);
  assert.ok(output.includes(`no executed cases: ${toolingOnly}`), output);
  assert.ok(!output.includes(`no executed cases: ${sibling}`), output);
  assert.ok(!output.includes(`no executed cases: ${legacy}`), output);

  for (const file of [everyMode, toolingOnly]) writeFileSync(join(root, file), passing);
  const active = run();
  assert.equal(active.status, 0, active.stdout + active.stderr);
});

const lanesFor = (root, file) => repositoryInventory(root).find(row => row.file === file)?.lanes;

const restricted = 'packages/database/test/s8-claim-restricted-rls.test.ts';

for (const [label, command, problem] of [
  [
    'an unknown runner',
    'node custom-runner.mjs',
    /Unsupported runner in domain-communications test:rls/u,
  ],
  [
    'a delegation cycle',
    'pnpm --filter @interdomestik/domain-communications test:rls',
    /Recursive package selector.*domain-communications test:rls/u,
  ],
  [
    'a conditional file selector',
    'tsx --test src/a.test.ts || true',
    /Unsupported file selector in domain-communications test:rls/u,
  ],
]) {
  test(`falls back to advisory when the RLS command has ${label}`, t => {
    const root = scratch(t);
    copyProtectedSelectors(root);
    const filename = join(root, 'packages/domain-communications/package.json');
    const manifest = JSON.parse(readFileSync(filename, 'utf8'));
    manifest.scripts['test:rls'] = command;
    writeFileSync(filename, JSON.stringify(manifest));
    const warnings = [];
    const existing = protectedLanes(root, [], [], (lane, error) => warnings.push([lane, error]));
    assert.deepEqual(
      existing.map(lane => lane.name),
      ['e2e-gate/journal-parity', 'audit/pg17-staging-fresh']
    );
    assert.equal(warnings[0]?.[0], 'e2e-gate/RLS');
    assert.match(warnings[0]?.[1].message, problem);
    const exchangeRates = 'packages/domain-membership-billing/test/exchange-rates-port.test.ts';
    const correspondence = 'packages/database/test/claim-correspondence.test.ts';
    const writer = 'packages/database/test/claim-correspondence-writers.test.ts';
    const files = [restricted, exchangeRates, correspondence, writer].concat(
      existing.flatMap(lane => lane.files)
    );
    assert.deepEqual(buildInventory(files, existing, []).slice(0, 4), [
      { file: restricted, lanes: ['advisory/node-pg16'] },
      { file: exchangeRates, lanes: ['advisory/node-pg16'] },
      { file: correspondence, lanes: ['advisory/node-pg16'] },
      { file: writer, lanes: ['advisory/node-pg16'] },
    ]);
  });
}

test('a disabled prerequisite removes protected PG16 credit', t => {
  const root = scratch(t);
  copyProtectedSelectors(root);
  updateWorkflow(root, ({ jobs }) => {
    jobs['validation-surface'].if = false;
  });
  const warnings = [];
  assert.deepEqual(
    protectedLanes(root, [], [], (lane, error) => warnings.push([lane, error])).map(
      lane => lane.name
    ),
    ['audit/pg17-staging-fresh']
  );
  assert.deepEqual(
    warnings.map(([lane]) => lane),
    ['e2e-gate/RLS', 'e2e-gate/journal-parity']
  );
  for (const [, error] of warnings) {
    assert.match(error.message, /Cannot prove the Prepare E2E Database step/u);
  }
});

test('the current conditional hosted contract matrix does not confer unconditional DB lane credit', t => {
  const root = contractFixture(t);
  assert.deepEqual(lanesFor(root, everyMode), ['advisory/contracts']);
  assert.deepEqual(lanesFor(root, toolingOnly), ['advisory/contracts']);
});

test('historical serial contract credit requires selection in both product and full modes', t => {
  const root = contractFixture(t, [], { historicalAudit: true });
  updateWorkflow(root, ({ jobs }) => {
    jobs.audit = {
      needs: ['validation-surface'],
      steps: [{ name: 'Run Audits', run: 'node scripts/ci/contract-suite-run.mjs' }],
    };
  });
  assert.deepEqual(lanesFor(root, everyMode), ['audit/contracts']);
  assert.deepEqual(lanesFor(root, toolingOnly), ['advisory/contracts']);
});

for (const [job, name, file, advisory] of [
  ['audit', 'Run Audits', everyMode, 'advisory/contracts'],
  ['unit', 'Release Gate Unit Tests', release, 'advisory/release-gate'],
]) {
  test(`routes ${name} to advisory when its workflow step or prerequisite is disabled`, t => {
    const root = contractFixture(t, [], { historicalAudit: job === 'audit' });
    updateWorkflow(root, ({ jobs }) => {
      if (job === 'audit') {
        jobs.audit = {
          needs: ['validation-surface'],
          steps: [{ name, run: 'node scripts/ci/contract-suite-run.mjs' }],
        };
      }
      delete jobs[job].steps.find(step => step.name === name).if;
    });
    assert.deepEqual(lanesFor(root, file), [
      job === 'audit' ? 'audit/contracts' : 'unit/release-gate',
    ]);
    updateWorkflow(root, ({ jobs }) => {
      jobs[job].steps.find(step => step.name === name).if = false;
    });
    assert.deepEqual(lanesFor(root, file), [advisory]);
    updateWorkflow(root, ({ jobs }) => {
      delete jobs[job].steps.find(step => step.name === name).if;
      jobs['validation-surface'].if = false;
    });
    assert.deepEqual(lanesFor(root, file), [advisory]);
  });
}
