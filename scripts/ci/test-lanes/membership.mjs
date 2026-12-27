import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contractTestPlan, RETIRED_LEGACY_FILES } from '../contract-test-shards.mjs';
import { repositoryInventory } from '../db-lanes/inventory.mjs';
import {
  LANE_DEFINITIONS,
  NODE_GUARD,
  readCommands,
  repoRoot,
  TEST_FILE,
} from './lane-commands.mjs';
import {
  coverageFiles,
  listBrowserSpecs,
  listSourceTests,
  NIGHTLY_PROJECTS,
  OTHER_TENANT,
  SET_ASIDE,
} from './runner-lists.mjs';
import { checkWays, recordWay, trackedActions } from './way.mjs';

export { repoRoot };
export const EXCLUSIONS = 'scripts/ci/test-lane-exclusions.json';
export const NIGHTLY_BROWSER = 'nightly/browser-regression';
export const NIGHTLY_TOOLS = 'nightly/repository-tools';

// Printed with every answer, so that nobody takes it for more than it is.
export const LIMIT =
  'The text on the way is what somebody read. The check cannot judge the quality of the reading, ' +
  'other workflows, scripts and imports, moved tags or branches, or runner and repository settings. ' +
  'Another workflow that uses the concurrency group of a lane can cancel that lane, and the lane keeps its credit. ' +
  'It does not prove case execution. ' +
  'A Vitest filter active only when VITEST is set and a describe already skipped by a helper can escape detection. ' +
  'Node files count by name or command list even if every case is skipped.';

const SOURCE_TEST = /^(?:apps|packages)\/[^/]+\/src\//u;
const BROWSER_SPEC = /^apps\/web\/e2e\/.+\.spec\.ts$/u;
// Playwright cannot see these: the case itself asks for a setting that no browser workflow gives.
const OPT_IN = /PILOT_DB_MUTATION_TESTS|WP12_1_M5_(?:PRECHECK|CUTOVER)/u;
// The database lanes leave this file to the coverage run, where its cases need no database.
const COVERAGE_RUNS = new Set(['packages/domain-claims/src/support-handoffs/queue.detail.test.ts']);
// Each group below shares one workflow.
const DATABASE_STEPS = { advisory: 'databasePg', conditional: 'pg17', 'e2e-gate': 'rls' };
const DATABASE_LANES = /^(?:advisory\/.+|e2e-gate\/(?:RLS|journal-parity)|conditional\/pg17-.+)$/u;
const TOOL_TEST =
  /^(?:scripts|tools\/[^/]+\/tests|packages\/qa\/src|apps\/web\/scripts)\/.+\.test\.(?:mjs|ts)$/u;

export function trackedTestFiles(root) {
  const output = execFileSync('/usr/bin/git', ['ls-files', '--cached', '--deduplicate', '-z'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  return output.split('\0').filter(file => TEST_FILE.test(file));
}

export function readExclusions(source) {
  let entries;
  try {
    entries = JSON.parse(source);
  } catch {
    throw new Error('test lane exclusions are not valid JSON');
  }
  if (!Array.isArray(entries) || !entries.length)
    throw new Error('test lane exclusions must have at least one entry');
  const byFile = new Map();
  for (const entry of entries) {
    const complete = ['file', 'reason', 'owner', 'removeWhen'].every(
      key => typeof entry?.[key] === 'string' && entry[key].trim()
    );
    if (!complete) throw new Error(`incomplete exclusion: ${entry?.file ?? 'without a file'}`);
    if (byFile.has(entry.file)) throw new Error(`duplicate exclusion: ${entry.file}`);
    byFile.set(entry.file, entry);
  }
  return byFile;
}

const union = sets => new Set(sets.flatMap(set => [...set]));

/** Runner selections and the state of the files on their ways. */
export function readSelections(root = repoRoot, files = trackedTestFiles(root)) {
  const read = file => readFileSync(join(root, file), 'utf8');
  const ways = checkWays(root);
  const { invocations, releaseGate, strict } = readCommands(read, ways.blocked);
  const specs = ({ args, env }) => listBrowserSpecs(root, args, env);
  const sources = files.filter(file => SOURCE_TEST.test(file));
  return {
    read,
    ways,
    contracts: new Set(Object.values(contractTestPlan(root).shards).flat()),
    releaseGate: new Set(releaseGate),
    coverage: coverageFiles(root, sources, read, invocations),
    database: new Map(repositoryInventory(root).map(row => [row.file, row])),
    helpers: listSourceTests(root, 'apps/web', ['--config', 'vitest.e2e.config.ts']),
    guards: new Set(
      read('scripts/e2e-strict-guards.sh')
        .split('\n')
        .filter(line => line.startsWith('node --test '))
        .map(line => line.slice('node --test '.length))
    ),
    browser: {
      signIn: specs(LANE_DEFINITIONS.signIn),
      oneDoor: union([specs(LANE_DEFINITIONS.frontDoor), specs(LANE_DEFINITIONS.smokeIda)]),
      gate: specs({ args: ['e2e/gate', 'e2e/security', '--project=gate-ks-sq'] }),
      smoke: specs(LANE_DEFINITIONS.smoke),
      strict: union(strict.map(args => specs({ args }))),
      nightly: specs({
        args: [...NIGHTLY_PROJECTS, `--grep-invert=${SET_ASIDE}|${OTHER_TENANT}`],
      }),
    },
  };
}

function browserLane(file, { browser, read }, credit) {
  if (browser.signIn.has(file)) return credit('gate', 'pr/browser-sign-in');
  // Their cases skip themselves on every tenant host, so only this lane counts for them.
  if (browser.oneDoor.has(file)) return credit('oneDoor', 'nightly/browser-one-door');
  if (OPT_IN.test(read(file))) return undefined;
  if (browser.gate.has(file)) return credit('gate', 'pr/browser-gate');
  if (browser.smoke.has(file)) return credit('smoke', 'pr/browser-smoke');
  if (browser.strict.has(file)) return credit('strict', 'nightly/browser-strict');
  return browser.nightly.has(file) ? credit('browser', NIGHTLY_BROWSER) : undefined;
}

function sourceLane(file, { coverage, database }, credit) {
  const row = database.get(file);
  // The database lanes keep their own list of files that they do not run.
  if (row?.exclusion && !COVERAGE_RUNS.has(file)) return undefined;
  for (const lane of row?.lanes ?? []) {
    if (!DATABASE_LANES.test(lane)) continue;
    const step = DATABASE_STEPS[lane.split('/')[0]];
    if (credit(step, 'database-lanes')) return 'database-lanes';
  }
  return coverage.has(file) ? credit('coverage', 'pr/unit-coverage') : undefined;
}

/** The first lane with inventory credit for a test file. */
export function laneOf(file, selections) {
  const credit = (step, lane) => (selections.ways?.blocked.has(step) ? undefined : lane);
  if (selections.contracts.has(file)) return credit('contracts', 'contracts');
  if (selections.releaseGate.has(file)) return credit('releaseGate', 'pr/release-gate');
  if (/^scripts\/ci\/db-lanes\/[^/]+\.test\.mjs$/u.test(file))
    return credit('databaseContracts', 'database-lanes/contracts');
  if (/^scripts\/ci\/test-lanes\/[^/]+\.test\.mjs$/u.test(file))
    return credit('laneContracts', 'test-lanes/contracts');
  if (BROWSER_SPEC.test(file)) return browserLane(file, selections, credit);
  if (selections.guards.has(file)) return credit('guards', 'pr/browser-guards');
  if (file === NODE_GUARD) return credit('nodeGuard', 'nightly/helpers');
  if (selections.helpers.has(file)) return credit('helpers', 'nightly/helpers');
  // The runner hands these files over one by one.
  if (TOOL_TEST.test(file) && !RETIRED_LEGACY_FILES.includes(file))
    return credit('tools', NIGHTLY_TOOLS);
  return sourceLane(file, selections, credit);
}

export function assignLanes(files, selections, exclusions) {
  const known = new Set(files);
  for (const file of exclusions.keys())
    if (!known.has(file)) throw new Error(`excluded file is not a tracked test: ${file}`);
  const lanes = new Map();
  const orphans = [];
  for (const file of files) {
    const lane = laneOf(file, selections);
    if (exclusions.has(file)) {
      if (lane && !lane.startsWith('nightly/'))
        throw new Error(`excluded file already has the lane ${lane}: ${file}`);
    } else if (lane) lanes.set(lane, [...(lanes.get(lane) ?? []), file]);
    else orphans.push(file);
  }
  if (orphans.length) {
    const message = `Test files in no lane and not listed with a reason: ${orphans.join(', ')}`;
    if (!selections.ways?.errors.length) throw new Error(message);
    selections.ways.errors.push(message);
  }
  return lanes;
}

export function repositoryLanes(root = repoRoot) {
  const files = trackedTestFiles(root);
  const selections = readSelections(root, files);
  const exclusions = readExclusions(selections.read(EXCLUSIONS));
  return { exclusions, lanes: assignLanes(files, selections, exclusions), selections };
}

export function main(args, root = repoRoot, tracked = trackedActions(root)) {
  if (args.length) {
    if (args.length !== 2 || args[0] !== '--record') throw new Error('Expected --record PATH');
    return recordWay(root, args[1], checkWays(root, undefined, tracked));
  }
  const {
    exclusions,
    lanes,
    selections: { ways },
  } = repositoryLanes(root);
  for (const [lane, files] of [...lanes].sort(([a], [b]) => a.localeCompare(b)))
    console.log(`${lane}: ${files.length}`);
  console.log(`listed with a reason: ${exclusions.size}`);
  console.log('LIMIT', LIMIT, ...ways.tags);
  if (ways.errors.length) throw new Error(ways.errors.join('\n'));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2));
