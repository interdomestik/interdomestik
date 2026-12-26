import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { contractTestPlan, RETIRED_LEGACY_FILES } from '../contract-test-shards.mjs';
import { readInvocations } from '../db-lanes/coverage-lane.mjs';
import { repositoryInventory } from '../db-lanes/inventory.mjs';
import { selectsKsGate } from '../db-lanes/playwright-gate.mjs';
import { LANE_STEPS, laneCommand } from './lane-steps.mjs';
import {
  coverageFiles,
  listBrowserSpecs,
  listSourceTests,
  NIGHTLY_PROJECTS,
  OTHER_TENANT,
  SET_ASIDE,
} from './runner-lists.mjs';

export const repoRoot = resolve(import.meta.dirname, '../../..');
export const EXCLUSIONS = 'scripts/ci/test-lane-exclusions.json';
export const NIGHTLY_BROWSER = 'nightly/browser-regression';
export const NIGHTLY_TOOLS = 'nightly/repository-tools';

// Printed with every answer, so that nobody takes it for more than it is.
export const LIMIT =
  'This shows which files a lane is wired to run, not which cases were executed. A Vitest filter that ' +
  'applies only while VITEST is set, or a describe that a helper has already skipped, is not seen.';

const TEST_FILE = /\.(?:test|spec|evidence|witness|vitest)\.[cm]?[jt]sx?$|\.test\.sh$/u;
const NODE_GUARD = 'scripts/tests/node-guard.test.sh';
const SOURCE_TEST = /^(?:apps|packages)\/[^/]+\/src\//u;
const BROWSER_SPEC = /^apps\/web\/e2e\/.+\.spec\.ts$/u;
// Playwright cannot see these: the case itself asks for a setting that no browser workflow gives.
const OPT_IN = /PILOT_DB_MUTATION_TESTS|WP12_1_M5_(?:PRECHECK|CUTOVER)/u;
// The database lanes leave this file to the coverage run, where its cases need no database.
const COVERAGE_RUNS = new Set(['packages/domain-claims/src/support-handoffs/queue.detail.test.ts']);
// The lanes of the database inventory whose way is known in lane-steps.mjs. The inventory names others
// too; their files count only if a lane below selects them.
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

// The one command that each step may hold. The others are read below.
const COMMANDS = {
  releaseGate: 'pnpm test:release-gate',
  journalParity: [
    'pnpm db:migrate',
    'if [[ "${{ github.event_name }}" != "pull_request" ]]; then',
    '  pnpm seed:e2e',
    '  pnpm seed:assert-e2e',
    'fi',
    'pnpm db:journal:parity',
  ].join('\n'),
  rls: 'pnpm db:rls:test',
  pg17: ['proof', 'a1', 'runtime-recovery']
    .map(name => `bash scripts/ci/staging-pg17-${name}.sh`)
    .join(' && '),
  contracts: 'pnpm test:ci:contracts:parallel',
  databaseContracts: 'node --test scripts/ci/db-lanes/*.test.mjs',
  databasePg: 'source scripts/ci/db-lanes/advisory-steps.sh pg',
  databaseUnit: 'source scripts/ci/db-lanes/advisory-steps.sh unit',
  guards: 'pnpm --filter @interdomestik/web run e2e:guards',
  gate: 'node scripts/run-e2e-lane.mjs "$E2E_LANE"',
  smoke: 'node scripts/run-e2e-lane.mjs pr-smoke',
  browser:
    'node scripts/ci/test-lanes/run.mjs browser --shard=${{ matrix.shardIndex }}/${{ matrix.shardTotal }}',
  oneDoor: [
    'failed=0',
    'pnpm --filter @interdomestik/web run test:smoke || failed=1',
    'node scripts/run-e2e-lane.mjs front-door || failed=1',
    'node scripts/run-e2e-lane.mjs smoke-ida || failed=1',
    'exit "$failed"',
  ].join('\n'),
  laneContracts: 'node --test scripts/ci/test-lanes/*.test.mjs',
  tools: 'node scripts/ci/test-lanes/run.mjs tools',
  nodeGuard: `bash ${NODE_GUARD}`,
  helpers: 'pnpm --filter @interdomestik/web exec vitest run --config vitest.e2e.config.ts',
};
const PLAYWRIGHT = 'pnpm --filter @interdomestik/web exec playwright test ';
// Anything else, such as --list, could end the command without a case.
const PLAYWRIGHT_WORD = /^(?:e2e\/[\w./-]+\.spec\.ts|--(?:project|workers)=[\w-]+)$/u;

// The arguments of the lanes in run-e2e-lane.mjs, with the text that defines each there.
const LANE_DEFINITIONS = {
  // The gate prepares its sign-ins with these arguments first.
  signIn: {
    text: "const setupArgs = ['e2e/setup.state.spec.ts', '--project=setup-ks', '--project=setup-mk'];",
    args: ['e2e/setup.state.spec.ts', '--project=setup-ks', '--project=setup-mk'],
  },
  smoke: {
    text: "'pr-smoke': { gatekeeper: true, playwrightArgs: ['--grep', '@smoke', '--project=ks-sq', '--project=mk-mk', '--workers=1'], },",
    args: ['--grep', '@smoke', '--project=ks-sq', '--project=mk-mk'],
  },
  frontDoor: {
    text: "'front-door': { env: { PW_FRONT_DOOR: '1' }, playwrightArgs: [ 'e2e/gate/front-door-session-context.spec.ts', '--project=front-door-ida-ks', '--project=front-door-ida-mk', ...strictWorkers, ], },",
    args: [
      'e2e/gate/front-door-session-context.spec.ts',
      '--project=front-door-ida-ks',
      '--project=front-door-ida-mk',
    ],
    env: { PW_FRONT_DOOR: '1' },
  },
  smokeIda: {
    text: "'smoke-ida': { gatekeeper: true, playwrightArgs: ['e2e/smoke/ida-dashboard-smoke.spec.ts', smokeIda, ...strictWorkers], },",
    args: ['e2e/smoke/ida-dashboard-smoke.spec.ts', '--project=smoke-ida'],
  },
};

/** The commands of all lanes; an error when a workflow or a script leaves doubt about one. */
export function laneCommands(read) {
  const commands = Object.fromEntries(
    Object.keys(LANE_STEPS).map(lane => [lane, laneCommand(read, lane)])
  );
  for (const [lane, command] of Object.entries(COMMANDS))
    if (commands[lane] !== command) throw new Error(`the lane ${lane} no longer runs: ${command}`);

  const { scripts } = JSON.parse(read('package.json'));
  const web = JSON.parse(read('apps/web/package.json')).scripts;
  const runner = read('scripts/run-e2e-lane.mjs');
  if (scripts['test:ci:contracts:parallel'] !== 'node scripts/ci/contract-test-shards.mjs parallel')
    throw new Error('test:ci:contracts:parallel is not the contract runner');
  if (web['e2e:guards'] !== 'cd ../.. && bash scripts/e2e-strict-guards.sh')
    throw new Error('e2e:guards is not the guard script');
  if (!selectsKsGate(yaml.load(read('.github/workflows/e2e-pr.yml')), runner))
    throw new Error('e2e-pr.yml no longer starts the browser gate in a known way');
  const definitions = Object.values(LANE_DEFINITIONS).map(({ text }) => text);
  for (const text of ["const smokeIda = '--project=smoke-ida';", ...definitions])
    if (!runner.replace(/\s+/gu, ' ').includes(text))
      throw new Error(`run-e2e-lane.mjs no longer defines ${text}`);

  const [strictShell, ...lines] = commands.strict.split('\n');
  const strict = lines.map(line =>
    line.startsWith(PLAYWRIGHT) ? line.slice(PLAYWRIGHT.length).split(' ') : ['']
  );
  if (
    strictShell !== 'set -euo pipefail' ||
    !strict.length ||
    !strict.flat().every(word => PLAYWRIGHT_WORD.test(word))
  )
    throw new Error('the strict browser step holds another command than playwright test');
  const invocations = readInvocations({ run: commands.coverage }, scripts);
  if (!invocations.length) throw new Error('cannot read what the coverage gate runs');
  const [release, option, ...releaseGate] = scripts['test:release-gate'].split(' ');
  if (release !== 'tsx' || option !== '--test' || !releaseGate.every(file => TEST_FILE.test(file)))
    throw new Error('cannot read what the release gate runs');
  return { invocations, releaseGate, strict };
}

const union = sets => new Set(sets.flatMap(set => [...set]));

/** What each lane is wired to run today, answered by its own runner or inventory. */
export function readSelections(root = repoRoot, files = trackedTestFiles(root)) {
  const read = file => readFileSync(join(root, file), 'utf8');
  const { invocations, releaseGate, strict } = laneCommands(read);
  const specs = ({ args, env }) => listBrowserSpecs(root, args, env);
  const sources = files.filter(file => SOURCE_TEST.test(file));
  return {
    read,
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

function browserLane(file, { browser, read }) {
  if (browser.signIn.has(file)) return 'pr/browser-sign-in';
  // Their cases skip themselves on every tenant host, so only this lane counts for them.
  if (browser.oneDoor.has(file)) return 'nightly/browser-one-door';
  if (OPT_IN.test(read(file))) return undefined;
  if (browser.gate.has(file)) return 'pr/browser-gate';
  if (browser.smoke.has(file)) return 'pr/browser-smoke';
  if (browser.strict.has(file)) return 'nightly/browser-strict';
  return browser.nightly.has(file) ? NIGHTLY_BROWSER : undefined;
}

function sourceLane(file, { coverage, database }) {
  const row = database.get(file);
  // The database lanes keep their own list of files that they do not run.
  if (row?.exclusion && !COVERAGE_RUNS.has(file)) return undefined;
  if (row?.lanes.some(lane => DATABASE_LANES.test(lane))) return 'database-lanes';
  return coverage.has(file) ? 'pr/unit-coverage' : undefined;
}

/** The first lane that is wired to run a test file, or undefined when none is. */
export function laneOf(file, selections) {
  if (selections.contracts.has(file)) return 'contracts';
  if (selections.releaseGate.has(file)) return 'pr/release-gate';
  if (/^scripts\/ci\/db-lanes\/[^/]+\.test\.mjs$/u.test(file)) return 'database-lanes/contracts';
  if (/^scripts\/ci\/test-lanes\/[^/]+\.test\.mjs$/u.test(file)) return 'test-lanes/contracts';
  if (BROWSER_SPEC.test(file)) return browserLane(file, selections);
  if (selections.guards.has(file)) return 'pr/browser-guards';
  if (file === NODE_GUARD || selections.helpers.has(file)) return 'nightly/helpers';
  // The runner hands these files over one by one.
  if (TOOL_TEST.test(file) && !RETIRED_LEGACY_FILES.includes(file)) return NIGHTLY_TOOLS;
  return sourceLane(file, selections);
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
  if (orphans.length)
    throw new Error(`Test files in no lane and not listed with a reason: ${orphans.join(', ')}`);
  return lanes;
}

export function repositoryLanes(root = repoRoot) {
  const files = trackedTestFiles(root);
  const selections = readSelections(root, files);
  const exclusions = readExclusions(selections.read(EXCLUSIONS));
  return { exclusions, lanes: assignLanes(files, selections, exclusions), selections };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { exclusions, lanes } = repositoryLanes();
  for (const [lane, files] of [...lanes].sort(([a], [b]) => a.localeCompare(b)))
    console.log(`${lane}: ${files.length}`);
  console.log(`listed with a reason: ${exclusions.size}`);
  console.log(LIMIT);
}
