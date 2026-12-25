import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assignLanes,
  laneOf,
  NIGHTLY_BROWSER,
  NIGHTLY_TOOLS,
  readExclusions,
  readSelections,
  repositoryLanes,
  trackedTestFiles,
  repoRoot,
} from './membership.mjs';

const entry = (file, change = {}) => ({
  file,
  reason: 'needs an operator',
  owner: 'Web E2E',
  removeWhen: 'a lane can supply it',
  ...change,
});
const none = new Map();
const selections = (change = {}) => ({
  read: () => '',
  security: new Set(['apps/web/e2e/security/headers.spec.ts']),
  nightly: new Set(['apps/web/e2e/golden/strict.spec.ts']),
  releaseGate: new Set(['scripts/release-gate/run.test.ts']),
  contracts: new Set(['scripts/ci/a.test.mjs']),
  guards: 'node --test apps/web/e2e/door-7b/guard.test.mjs\n',
  ...change,
});

test('every tracked test file has a lane or stands on the list with its reason', () => {
  const { exclusions, lanes } = repositoryLanes();
  const files = trackedTestFiles(repoRoot);
  const assigned = [...lanes.values()].flat();
  assert.equal(new Set(assigned).size, assigned.length);
  assert.equal(assigned.length + exclusions.size, files.length);
  for (const lane of [NIGHTLY_BROWSER, NIGHTLY_TOOLS, 'pr/browser-gate', 'pr/unit-coverage'])
    assert.ok(lanes.get(lane)?.length, `${lane} is empty`);
});

test('each kind of test file is found in the lane that runs it', () => {
  const lanes = {
    'apps/web/e2e/gate/x.spec.ts': 'pr/browser-gate',
    'apps/web/e2e/security/headers.spec.ts': 'pr/browser-gate',
    'apps/web/e2e/security/other.spec.ts': NIGHTLY_BROWSER,
    'apps/web/e2e/golden/strict.spec.ts': 'nightly/browser-strict',
    'apps/web/e2e/new.spec.ts': NIGHTLY_BROWSER,
    'apps/web/e2e/gate/front-door-session-context.spec.ts': 'nightly/browser-one-door',
    'apps/web/e2e/smoke/ida-dashboard-smoke.spec.ts': 'nightly/browser-one-door',
    'apps/web/e2e/door-7b/guard.test.mjs': 'pr/browser-guards',
    'apps/web/src/a.test.tsx': 'pr/unit-coverage',
    'packages/domain-x/src/a.test.ts': 'pr/unit-coverage',
    'packages/database/test/a.test.ts': 'database-lanes',
    'scripts/ci/a.test.mjs': 'pr/contracts',
    'scripts/release-gate/run.test.ts': 'pr/release-gate',
    'scripts/release-gate/forgotten.test.ts': NIGHTLY_TOOLS,
    'scripts/tool.test.mjs': NIGHTLY_TOOLS,
    'scripts/tests/node-guard.test.sh': 'nightly/helpers',
    'apps/web/e2e/fixtures/a.vitest.ts': 'nightly/helpers',
  };
  for (const [file, lane] of Object.entries(lanes)) assert.equal(laneOf(file, selections()), lane);
  assert.equal(
    laneOf('apps/web/e2e/x.spec.ts', selections({ read: () => "test('@smoke opens'" })),
    'pr/browser-smoke'
  );
});

test('a file that no runner would pick up is refused until it is listed', () => {
  for (const file of [
    'apps/web/src/a.spec.ts', // Vitest reads only .test files there.
    'apps/web/e2e/door-7b/a.evidence.ts',
    'packages/ui/src/a.test.ts',
    'scripts/tests/a.test.sh',
  ]) {
    assert.throws(() => assignLanes([file], selections(), none), /in no lane/u, file);
    const listed = readExclusions(JSON.stringify([entry(file)]));
    assert.equal(assignLanes([file], selections(), listed).size, 0);
  }
});

test('a set-aside browser spec and a picture baseline need a reason', () => {
  for (const source of [
    "test('@quarantine x'",
    "test('@legacy x'",
    "test.describe.skip('x'",
    "test.skip(!RUN_SEEDED_DATA_TESTS, 'x')",
  ])
    assert.equal(
      laneOf('apps/web/e2e/x.spec.ts', selections({ read: () => source })),
      undefined,
      source
    );
  assert.equal(laneOf('apps/web/e2e/visual/x.visual.spec.ts', selections()), undefined);
});

test('a gate spec whose cases all wait for a setting that no workflow gives needs a reason', () => {
  for (const [file, source] of [
    ['gate/x.spec.ts', "test.skip(!process.env.PILOT_DB_MUTATION_TESTS, 'x')"],
    ['gate/x.spec.ts', "test.skip(process.env.WP12_1_M5_CUTOVER !== '1')"],
    ['security/headers.spec.ts', "test.skip(CSP_NONCE_MODE !== 'report', 'x')"],
  ])
    assert.equal(
      laneOf(`apps/web/e2e/${file}`, selections({ read: () => source })),
      undefined,
      source
    );
});

test('a list entry must name an existing file that no pull request lane runs', () => {
  const gate = 'apps/web/e2e/gate/x.spec.ts';
  const listed = readExclusions(JSON.stringify([entry(gate)]));
  assert.throws(() => assignLanes([gate], selections(), listed), /already runs in pr/u);
  assert.throws(() => assignLanes([], selections(), listed), /not a tracked test/u);
});

test('a missing, empty, unparseable or incomplete list is refused', () => {
  for (const source of ['', '{', '[]', '{}', 'null']) assert.throws(() => readExclusions(source));
  for (const key of ['file', 'reason', 'owner', 'removeWhen'])
    assert.throws(
      () => readExclusions(JSON.stringify([entry('a.test.ts', { [key]: ' ' })])),
      /incomplete/u
    );
  assert.throws(
    () => readExclusions(JSON.stringify([entry('a.test.ts'), entry('a.test.ts')])),
    /duplicate/u
  );
});

test('the selections come from the workflows, and a root without them is refused', () => {
  const current = readSelections();
  assert.ok(current.security.size >= 3);
  assert.ok(current.nightly.has('apps/web/e2e/golden/subscription-entry.spec.ts'));
  assert.throws(() => readSelections(import.meta.dirname));
});

test('a browser spec that closes a tenant switch asks for a pass of its own', () => {
  const closing = trackedTestFiles(repoRoot)
    .filter(file => /^apps\/web\/e2e\/.+\.spec\.ts$/u.test(file))
    .map(file => [file, readFileSync(join(repoRoot, file), 'utf8')])
    .filter(([, source]) => /\bwithClosed(?:PublicIntake|NewSales)\b/u.test(source));
  assert.ok(closing.length, 'no spec closes a switch: remove the extra pass');
  // The gate runs its specs one at a time.
  for (const [file, source] of closing)
    assert.ok(file.includes('/e2e/gate/') || source.includes("tag: '@closes-switch'"), file);
});
