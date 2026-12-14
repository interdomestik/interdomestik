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
import { requiredAuditMatrix } from './workflow-selectors.mjs';

const readYaml = file => yaml.load(readFileSync(join(repoRoot, file), 'utf8'));
const workflow = name => readYaml(`.github/workflows/${name}.yml`);
const lanes = workflow('database-lanes');
const job = lanes.jobs['database-lanes-advisory'];

test('PG refuses to run without a successful journal build', () => {
  const step = job.steps.find(candidate => candidate.id === 'pg');
  assert.equal(step.env.MIGRATION_OUTCOME, '${{ steps.migration.outcome }}');
  for (const outcome of ['failure', 'skipped', '']) {
    const run = spawnSync('/bin/bash', ['-ec', step.run], {
      cwd: repoRoot,
      env: { MIGRATION_OUTCOME: outcome },
      encoding: 'utf8',
    });
    assert.equal(run.status, 1);
    assert.match(run.stdout, /PG tests require a successful journal build/u);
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
  for (const id of ['contract', 'inventory', 'unit', 'migration', 'pg']) {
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
    [{ PG_OUTCOME: 'failure' }, 1, /PG: failure/u],
    [{ PG_OUTCOME: 'skipped' }, 1, /PG: skipped/u],
    [{ PG_OUTCOME: '' }, 1, /PG: missing/u],
  ]) {
    const run = spawnSync('/bin/bash', ['-e', '-o', 'pipefail', '-c', summary.run], {
      cwd: repoRoot,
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
    const run = spawnSync('/bin/bash', ['-e', '-o', 'pipefail', '-c', summary.run], {
      cwd: repoRoot,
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

function contractFixture(t, extra = []) {
  const planFiles = [...Object.values(GUARD_TRUST_SHARDS).flat(), ...RETIRED_LEGACY_FILES];
  return inventoryFixture(t, [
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
  ]);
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
      ['e2e-gate/journal-parity']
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
      { file: restricted, lanes: ['advisory/node-pg'] },
      { file: exchangeRates, lanes: ['advisory/node-pg'] },
      { file: correspondence, lanes: ['advisory/node-pg'] },
      { file: writer, lanes: ['advisory/node-pg'] },
    ]);
  });
}

test('a disabled prerequisite removes protected PG credit', t => {
  const root = scratch(t);
  copyProtectedSelectors(root);
  updateWorkflow(root, ({ jobs }) => {
    jobs['validation-surface'].if = false;
  });
  const warnings = [];
  assert.deepEqual(
    protectedLanes(root, [], [], (lane, error) => warnings.push([lane, error])),
    []
  );
  assert.deepEqual(
    warnings.map(([lane]) => lane),
    ['e2e-gate/RLS', 'e2e-gate/journal-parity']
  );
  for (const [, error] of warnings) {
    assert.match(error.message, /Cannot prove the Prepare E2E Database step/u);
  }
});

test('local inventory uses the full contract fallback without PR metadata', t => {
  const root = contractFixture(t);
  assert.deepEqual(lanesFor(root, everyMode), ['advisory/contracts']);
  assert.deepEqual(lanesFor(root, toolingOnly), ['advisory/contracts']);
});

test('release-gate tests use advisory when their workflow step or prerequisite is disabled', t => {
  const root = contractFixture(t);
  const step = jobs => jobs.unit.steps.find(step => step.name === 'Release Gate Unit Tests');
  updateWorkflow(root, ({ jobs }) => {
    delete step(jobs).if;
  });
  assert.deepEqual(lanesFor(root, release), ['unit/release-gate']);
  updateWorkflow(root, ({ jobs }) => {
    step(jobs).if = false;
  });
  assert.deepEqual(lanesFor(root, release), ['advisory/release-gate']);
  updateWorkflow(root, ({ jobs }) => {
    delete step(jobs).if;
    jobs['validation-surface'].if = false;
  });
  assert.deepEqual(lanesFor(root, release), ['advisory/release-gate']);
});

test('unrecognized workflow wiring confers no audit credit', () => {
  const current = () => [
    workflow('ci'),
    workflow('ci-audit-contracts'),
    readYaml('.github/actions/ci-audit-verdict/action.yml'),
  ];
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
