import assert from 'node:assert/strict';
import { readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareCodeUnits } from './db-access-order.mjs';

const fixture = new URL('./fixtures/mk-gate-expected-skips.json', import.meta.url);
const project = 'gate-mk-mk';
const writeBaseline = 'node scripts/ci/mk-gate-skip-report.mjs --write-baseline <report.json>';
const displayId = id => JSON.parse(id).join(' › ');

function consistentOutcome({ status, expectedStatus, results }) {
  if (!Array.isArray(results) || results.length === 0) return false;
  const attempts = results.map(attempt => attempt?.status);
  const last = attempts.at(-1);
  switch (status) {
    case 'expected':
      return (
        ['passed', 'failed'].includes(expectedStatus) &&
        last === expectedStatus &&
        attempts.every(attempt => attempt === expectedStatus || attempt === 'skipped')
      );
    case 'skipped':
      return expectedStatus === 'skipped' && attempts.every(attempt => attempt === 'skipped');
    case 'flaky':
      return (
        expectedStatus === 'passed' &&
        last === 'passed' &&
        attempts.some(attempt => attempt === 'failed' || attempt === 'timedOut') &&
        attempts.every(attempt => ['passed', 'failed', 'timedOut', 'skipped'].includes(attempt))
      );
    default:
      return false;
  }
}

function collect(report, allowOtherProjects = false) {
  assert.ok(Array.isArray(report?.suites), 'Missing MK gate report suites');
  assert.ok(
    Array.isArray(report.errors) && report.errors.length === 0,
    'Invalid MK gate report errors'
  );
  const tests = new Set();
  const skipped = new Set();
  const retried = new Map();

  function visit(suite, parents) {
    assert.ok(Array.isArray(suite?.specs), 'Invalid MK gate report suite');
    for (const spec of suite.specs) {
      assert.ok(
        typeof spec?.file === 'string' &&
          spec.file &&
          typeof spec.title === 'string' &&
          spec.title &&
          Array.isArray(spec.tests) &&
          spec.tests.length > 0,
        'Invalid MK gate report spec'
      );
      const records = allowOtherProjects
        ? spec.tests.filter(test => test?.projectName === project)
        : spec.tests;
      if (records.length === 0) continue;
      assert.equal(records.length, 1, 'Invalid MK gate report spec');
      const [result] = records;
      assert.equal(result?.projectName, project, 'Wrong project in MK gate report');
      const id = JSON.stringify([spec.file, ...parents, spec.title]);
      assert.ok(consistentOutcome(result), `Inconsistent MK gate test result: ${displayId(id)}`);
      assert.ok(!tests.has(id), `Duplicate MK gate test: ${displayId(id)}`);
      tests.add(id);
      if (result.status === 'skipped') skipped.add(id);
      if (result.status === 'flaky')
        retried.set(
          id,
          result.results.map(item => item.status)
        );
    }
    assert.ok(
      suite.suites === undefined || Array.isArray(suite.suites),
      'Invalid MK gate nested suites'
    );
    for (const nested of suite.suites ?? []) {
      assert.ok(typeof nested?.title === 'string', 'Missing MK gate suite title');
      visit(nested, [...parents, nested.title]);
    }
  }

  // The top-level suite is the file. Nested suite titles belong to the test identity.
  for (const suite of report.suites) visit(suite, []);
  assert.ok(tests.size > 0, 'Empty MK gate report');
  return { tests, skipped, retried };
}

function baselineIds(group) {
  return new Set(
    Object.entries(group).flatMap(([file, paths]) =>
      paths.map(titles => JSON.stringify([file, ...titles]))
    )
  );
}

// A pass after a retry keeps the hosted job's result, but R-04 never counts it as clean MK parity:
// the hosted-only merge path then requires a fresh full M4 gate.
export function assertMkGateSkips(report) {
  const { tests, skipped, retried } = collect(report);
  const baseline = JSON.parse(readFileSync(fixture, 'utf8'));
  const baselineTests = baselineIds(baseline.tests);
  const baselineSkips = baselineIds(baseline.skipped);
  const addedTests = tests.difference(baselineTests);
  const missingTests = baselineTests.difference(tests);
  const unexpectedSkips = skipped.difference(baselineSkips);
  const differences = [];
  if (addedTests.size || missingTests.size) {
    differences.push(
      'MK gate tests differ from the M4 baseline',
      ...[...addedTests].sort(compareCodeUnits).map(id => `+ ${displayId(id)}`),
      ...[...missingTests].sort(compareCodeUnits).map(id => `- ${displayId(id)}`)
    );
  }
  if (unexpectedSkips.size) {
    differences.push(
      'MK gate has unexpected hosted skips outside the M4 baseline',
      ...[...unexpectedSkips].sort(compareCodeUnits).map(id => `+ ${displayId(id)}`)
    );
  }
  if (differences.length) {
    throw new Error(
      [
        ...differences,
        `For intentional MK test changes, regenerate the baseline from a complete M4 gate report: ${writeBaseline}`,
      ].join('\n')
    );
  }
  for (const id of [...baselineSkips.difference(skipped)].sort(compareCodeUnits)) {
    console.info(`Info: Hosted MK gate ran an M4 baseline skip: ${displayId(id)}`);
  }
  const retriedIds = [...retried.keys()].sort(compareCodeUnits);
  for (const id of retriedIds) {
    console.warn(
      `Warning: Hosted MK gate test passed only after retry (attempts: ${retried.get(id).join(', ')}); R-04 requires a full M4 gate: ${displayId(id)}`
    );
  }
  return { retried: retriedIds.map(id => ({ id: JSON.parse(id), attempts: retried.get(id) })) };
}

function groupByFile(ids) {
  const group = Object.create(null);
  for (const id of [...ids].sort(compareCodeUnits)) {
    const [file, ...titles] = JSON.parse(id);
    group[file] ??= [];
    group[file].push(titles);
  }
  return group;
}

if (import.meta.main) {
  const [flag, reportPath] = process.argv.slice(2);
  assert.ok(flag === '--write-baseline' && reportPath && process.argv.length === 4, writeBaseline);
  assert.ok(
    process.env.GITHUB_ACTIONS !== 'true' && process.env.CI === undefined,
    '--write-baseline is disabled in CI; regenerate locally from a complete M4 gate report.'
  );
  const repoRoot = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
  const resolved = path.resolve(reportPath);
  const relative = path.relative(repoRoot, resolved);
  const invalidReport = 'Report must be a regular .json file inside the repository';
  if (
    relative.startsWith('..') ||
    path.isAbsolute(relative) ||
    path.extname(resolved) !== '.json'
  ) {
    throw new Error(invalidReport);
  }
  const canonical = realpathSync(resolved);
  if (!canonical.startsWith(`${repoRoot}${path.sep}`) || path.extname(canonical) !== '.json') {
    throw new Error(invalidReport);
  }
  assert.ok(statSync(canonical).isFile(), invalidReport);
  const { tests, skipped } = collect(JSON.parse(readFileSync(canonical, 'utf8')), true);
  const fixturePath = fileURLToPath(fixture);
  const { format, resolveConfig } = await import('prettier');
  const contents = JSON.stringify({ tests: groupByFile(tests), skipped: groupByFile(skipped) });
  const options = await resolveConfig(fixturePath);
  writeFileSync(fixturePath, await format(contents, { ...options, filepath: fixturePath }));
  console.log(`Wrote MK gate baseline with ${tests.size} tests and ${skipped.size} skips.`);
}
