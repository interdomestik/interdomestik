import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  assignLanes,
  laneOf,
  LIMIT,
  NIGHTLY_BROWSER,
  NIGHTLY_TOOLS,
  readExclusions,
  readSelections,
  repositoryLanes,
  trackedTestFiles,
  repoRoot,
} from './membership.mjs';
import { checkWays } from './way.mjs';

const repository = repositoryLanes();
const entry = (file, change = {}) => ({
  file,
  reason: 'needs an operator',
  owner: 'Web E2E',
  removeWhen: 'a lane can supply it',
  ...change,
});
const none = new Map();
const E2E = 'apps/web/e2e';
const selections = ({ browser = {}, ...change } = {}) => ({
  read: () => '',
  contracts: new Set(['scripts/ci/a.test.mjs']),
  releaseGate: new Set(['scripts/release-gate/run.test.ts']),
  coverage: new Set(['apps/web/src/a.test.tsx', 'packages/domain-x/src/a.test.ts']),
  database: new Map(),
  helpers: new Set([`${E2E}/fixtures/a.vitest.ts`]),
  guards: new Set([`${E2E}/door-7b/guard.test.mjs`]),
  browser: {
    signIn: new Set([`${E2E}/setup.state.spec.ts`]),
    oneDoor: new Set([`${E2E}/gate/door.spec.ts`]),
    gate: new Set([`${E2E}/gate/x.spec.ts`, `${E2E}/gate/door.spec.ts`]),
    smoke: new Set([`${E2E}/smoke.spec.ts`]),
    strict: new Set([`${E2E}/golden/strict.spec.ts`]),
    nightly: new Set([`${E2E}/new.spec.ts`, `${E2E}/smoke.spec.ts`]),
    ...browser,
  },
  ...change,
});

test('every tracked test file has a lane or stands on the list with its reason', () => {
  const { exclusions, lanes } = repository;
  const files = trackedTestFiles(repoRoot);
  const assigned = [...lanes.values()].flat();
  assert.equal(new Set(assigned).size, assigned.length);
  assert.equal(assigned.length + exclusions.size, files.length);
  for (const lane of [NIGHTLY_BROWSER, NIGHTLY_TOOLS, 'pr/browser-gate', 'pr/unit-coverage'])
    assert.ok(lanes.get(lane)?.length, `${lane} is empty`);
  assert.deepEqual(lanes.get('nightly/browser-one-door'), [
    `${E2E}/gate/front-door-session-context.spec.ts`,
    `${E2E}/smoke/ida-dashboard-smoke.spec.ts`,
  ]);
});

test('each kind of test file is found in the lane that is wired to run it', () => {
  const lanes = {
    'apps/web/e2e/setup.state.spec.ts': 'pr/browser-sign-in',
    'apps/web/e2e/gate/x.spec.ts': 'pr/browser-gate',
    'apps/web/e2e/gate/door.spec.ts': 'nightly/browser-one-door',
    'apps/web/e2e/smoke.spec.ts': 'pr/browser-smoke',
    'apps/web/e2e/golden/strict.spec.ts': 'nightly/browser-strict',
    'apps/web/e2e/new.spec.ts': NIGHTLY_BROWSER,
    'apps/web/e2e/door-7b/guard.test.mjs': 'pr/browser-guards',
    'apps/web/src/a.test.tsx': 'pr/unit-coverage',
    'packages/domain-x/src/a.test.ts': 'pr/unit-coverage',
    'scripts/ci/a.test.mjs': 'contracts',
    'scripts/release-gate/run.test.ts': 'pr/release-gate',
    'scripts/release-gate/forgotten.test.ts': NIGHTLY_TOOLS,
    'scripts/tool.test.mjs': NIGHTLY_TOOLS,
    'scripts/tests/node-guard.test.sh': 'nightly/helpers',
    'apps/web/e2e/fixtures/a.vitest.ts': 'nightly/helpers',
  };
  for (const [file, lane] of Object.entries(lanes)) assert.equal(laneOf(file, selections()), lane);
});

test('a changed nightly workflow leaves the PR and tool lanes credited', () => {
  const ways = checkWays(repoRoot, path => {
    const source = readFileSync(join(repoRoot, path));
    return path === '.github/workflows/e2e-nightly.yml' ? source + '# edit' : source;
  });
  const lane = file => laneOf(file, selections({ ways }));
  for (const name of ['new', 'golden/strict', 'gate/door'])
    assert.equal(lane(`${E2E}/${name}.spec.ts`), undefined);
  assert.equal(lane(`${E2E}/gate/x.spec.ts`), 'pr/browser-gate');
  assert.equal(lane('scripts/tool.test.mjs'), NIGHTLY_TOOLS);
  assert.equal(lane('apps/web/src/a.test.tsx'), 'pr/unit-coverage');
});

test('a database test counts only where the database lanes themselves select it', () => {
  const file = 'packages/database/test/pg/a.test.ts';
  const lane = row => laneOf(file, selections({ database: new Map([[file, { file, ...row }]]) }));
  assert.equal(lane({ lanes: ['advisory/node-pg'] }), 'database-lanes');
  assert.equal(lane({ lanes: ['e2e-gate/RLS'] }), 'database-lanes');
  // A lane of the inventory whose way nobody has proven here.
  assert.equal(lane({ lanes: ['e2e-gate/other'] }), undefined);
  assert.equal(lane({ lanes: [], exclusion: { reason: 'needs PostgreSQL 16' } }), undefined);
  assert.equal(laneOf(file, selections()), undefined);
  // The review's own example, in the repository as it stands.
  const { database } = repository.selections;
  const refused = [...database.values()].filter(row => row.exclusion).map(row => row.file);
  assert.ok(refused.includes('packages/database/test/pg/office-posture-pg16.test.ts'));
  for (const name of refused)
    assert.notEqual(laneOf(name, repository.selections), 'database-lanes', name);
});

test('a source test that skips itself without its database gets no coverage credit', () => {
  const file = 'apps/web/src/a.test.tsx';
  const row = { file, lanes: [], exclusion: { reason: 'opt-in' } };
  assert.equal(laneOf(file, selections({ database: new Map([[file, row]]) })), undefined);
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

test('a browser spec that Playwright selects for no lane needs a reason', () => {
  const read = () => '// Not part of @smoke';
  for (const file of ['apps/web/e2e/x.spec.ts', 'apps/web/e2e/visual/x.visual.spec.ts'])
    assert.equal(laneOf(file, selections({ read })), undefined, file);
  // As it stands: every case of these is set aside or skipped, though each file is a spec.
  for (const name of [
    'TEMPLATE.strict',
    'dashboard-stats',
    'full-seed',
    'seeded-data',
    'messaging',
  ])
    assert.equal(laneOf(`${E2E}/${name}.spec.ts`, repository.selections), undefined, name);
});

test('a gate spec whose cases all wait for a setting that no workflow gives needs a reason', () => {
  for (const source of [
    "test.skip(!PILOT_DB_MUTATION_TESTS, 'x')",
    "test.skip(WP12_1_M5_CUTOVER !== '1')",
    "test.skip(WP12_1_M5_PRECHECK !== '1')",
  ])
    assert.equal(
      laneOf(`${E2E}/gate/x.spec.ts`, selections({ read: () => source })),
      undefined,
      source
    );
});

test('a list entry must name an existing file that no pull request lane runs', () => {
  const gate = 'apps/web/e2e/gate/x.spec.ts';
  const listed = readExclusions(JSON.stringify([entry(gate)]));
  assert.throws(() => assignLanes([gate], selections(), listed), /already has the lane pr/u);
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

test('the description carries the same limit as the printed answer', () => {
  const description = readFileSync(join(import.meta.dirname, 'MODULE.md'), 'utf8');
  assert.ok(description.includes(LIMIT));
});

test('a root without the workflows is refused', () => {
  assert.throws(() => readSelections(import.meta.dirname, []));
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
