import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { listContractTestFiles, RETIRED_LEGACY_FILES } from '../contract-test-shards.mjs';
import { selectsKsGate } from '../db-lanes/playwright-gate.mjs';

export const repoRoot = resolve(import.meta.dirname, '../../..');
export const EXCLUSIONS = 'scripts/ci/test-lane-exclusions.json';
export const NIGHTLY_BROWSER = 'nightly/browser-regression';
export const NIGHTLY_TOOLS = 'nightly/repository-tools';

const TEST_FILE = /\.(?:test|spec|evidence|witness|vitest)\.[cm]?[jt]sx?$|\.test\.sh$/u;
const NODE_GUARD = 'scripts/tests/node-guard.test.sh';
const BROWSER_HELPER = /^apps\/web\/e2e\/.+\.vitest\.ts$/u;
const WORKFLOWS = '.github/workflows';
const PROJECT = /^(?:apps\/web|packages\/(?:domain-[^/]+|shared-auth))\/src\/.+\.test\.tsx?$/u;
const PACKAGE_DATABASE_TEST = /^packages\/[^/]+\/test\/.+\.test\.ts$/u;
const BROWSER_SPEC = /^apps\/web\/e2e\/.+\.spec\.ts$/u;
// Their cases skip themselves on every tenant host; only the lane of the one door (ida.*) runs them.
const ONE_DOOR = new Map([
  ['apps/web/e2e/gate/front-door-session-context.spec.ts', 'front-door'],
  ['apps/web/e2e/smoke/ida-dashboard-smoke.spec.ts', 'smoke-ida'],
]);
// Settings that a whole spec waits for and that no browser workflow gives.
const OPT_IN =
  /RUN_SEEDED_DATA_TESTS|PILOT_DB_MUTATION_TESTS|WP12_1_M5_(?:PRECHECK|CUTOVER)|CSP_NONCE_MODE !== 'report'/u;
// A tag or a skipped top-level block.
const SET_ASIDE = /@(?:quarantine|legacy)\b|^test\.describe\.skip\(/mu;
const TOOL_TEST =
  /^(?:scripts|tools\/[^/]+\/tests|packages\/qa\/src|apps\/web\/scripts)\/.+\.test\.(?:mjs|ts)$/u;

export function trackedTestFiles(root) {
  const output = execFileSync('git', ['ls-files', '--cached', '--deduplicate', '-z'], {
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

/** Every `run` text of a workflow's steps, or an error when the workflow has none. */
function runTexts(read, name) {
  const jobs = Object.values(yaml.load(read(`${WORKFLOWS}/${name}`))?.jobs ?? {});
  const texts = jobs.flatMap(job => job.steps ?? []).flatMap(step => (step.run ? [step.run] : []));
  if (!texts.length) throw new Error(`${name} runs nothing`);
  return texts;
}

function requireCommand(read, workflow, command) {
  if (!runTexts(read, workflow).some(text => text.includes(command)))
    throw new Error(`${workflow} no longer runs: ${command}`);
}

const listed = (values, what) => {
  if (!values.length) throw new Error(`empty selection: ${what}`);
  return new Set(values);
};

/** What the workflows select today, read from the files that they run. */
export function readSelections(root = repoRoot) {
  const read = file => readFileSync(join(root, file), 'utf8');
  if (!selectsKsGate(yaml.load(read(`${WORKFLOWS}/e2e-pr.yml`)), read('scripts/run-e2e-lane.mjs')))
    throw new Error('cannot prove that e2e-pr.yml runs the browser gate');
  requireCommand(read, 'e2e-pr.yml', 'run-e2e-lane.mjs pr-smoke');
  requireCommand(read, 'e2e-pr.yml', 'e2e:guards');
  requireCommand(read, 'ci.yml', 'pnpm coverage:gate');
  requireCommand(read, 'ci.yml', 'pnpm test:release-gate');
  requireCommand(read, 'contracts-nightly.yml', 'pnpm test:ci:contracts:parallel');
  requireCommand(read, 'database-lanes.yml', 'node --test scripts/ci/db-lanes/*.test.mjs');
  requireCommand(read, 'test-lanes.yml', 'node --test scripts/ci/test-lanes/*.test.mjs');
  requireCommand(read, 'test-lanes.yml', 'node scripts/ci/test-lanes/run.mjs tools');
  requireCommand(read, 'test-lanes.yml', `bash ${NODE_GUARD}`);
  requireCommand(read, 'test-lanes.yml', 'vitest run --config vitest.e2e.config.ts');
  requireCommand(read, 'e2e-nightly.yml', 'node scripts/ci/test-lanes/run.mjs browser');
  const laneRunner = read('scripts/run-e2e-lane.mjs');
  for (const [file, lane] of ONE_DOOR) {
    requireCommand(read, 'e2e-nightly.yml', `node scripts/run-e2e-lane.mjs ${lane}`);
    if (!laneRunner.includes(`'${file.replace('apps/web/', '')}'`))
      throw new Error(`run-e2e-lane.mjs no longer names ${file}`);
  }

  const config = read('apps/web/playwright.config.ts');
  const security = /const GATE_SECURITY_MATCH = \[([^\]]*)\];/u.exec(config)?.[1] ?? '';
  const nightly = runTexts(read, 'e2e-nightly.yml').filter(text =>
    text.includes('playwright test')
  );
  return {
    read,
    security: listed(
      Array.from(security.matchAll(/'(security\/[^']+)'/gu), match => `apps/web/e2e/${match[1]}`),
      'browser security specs'
    ),
    nightly: listed(
      nightly.flatMap(text =>
        Array.from(text.matchAll(/\be2e\/[\w./-]+\.spec\.ts/gu), match => `apps/web/${match[0]}`)
      ),
      'nightly browser specs'
    ),
    releaseGate: listed(
      JSON.parse(read('package.json'))
        .scripts['test:release-gate'].split(' ')
        .filter(word => TEST_FILE.test(word)),
      'release gate tests'
    ),
    contracts: listed(
      listContractTestFiles(root).filter(file => !RETIRED_LEGACY_FILES.includes(file)),
      'contract tests'
    ),
    guards: read('scripts/e2e-strict-guards.sh'),
  };
}

function browserLane(file, selections) {
  if (file === 'apps/web/e2e/setup.state.spec.ts') return 'pr/browser-sign-in';
  if (ONE_DOOR.has(file)) return 'nightly/browser-one-door';
  if (OPT_IN.test(selections.read(file))) return undefined;
  if (file.startsWith('apps/web/e2e/gate/') || selections.security.has(file))
    return 'pr/browser-gate';
  if (/@smoke\b/u.test(selections.read(file))) return 'pr/browser-smoke';
  if (selections.nightly.has(file)) return 'nightly/browser-strict';
  // The tenant projects ignore the picture baselines, and set-aside cases run nowhere.
  if (file.startsWith('apps/web/e2e/visual/') || SET_ASIDE.test(selections.read(file)))
    return undefined;
  return NIGHTLY_BROWSER;
}

/** The first lane that runs a test file, or undefined when none does. */
export function laneOf(file, selections) {
  if (selections.contracts.has(file)) return 'pr/contracts';
  if (selections.releaseGate.has(file)) return 'pr/release-gate';
  if (PROJECT.test(file)) return 'pr/unit-coverage';
  // The database lanes keep their own inventory, which refuses a file without a lane.
  if (PACKAGE_DATABASE_TEST.test(file)) return 'database-lanes';
  if (/^scripts\/ci\/db-lanes\/[^/]+\.test\.mjs$/u.test(file)) return 'database-lanes/contracts';
  if (/^scripts\/ci\/test-lanes\/[^/]+\.test\.mjs$/u.test(file)) return 'test-lanes/contracts';
  if (BROWSER_SPEC.test(file)) return browserLane(file, selections);
  if (selections.guards.includes(`node --test ${file}\n`)) return 'pr/browser-guards';
  if (file === NODE_GUARD || BROWSER_HELPER.test(file)) return 'nightly/helpers';
  if (TOOL_TEST.test(file) && !RETIRED_LEGACY_FILES.includes(file)) return NIGHTLY_TOOLS;
  return undefined;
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
        throw new Error(`excluded file already runs in ${lane}: ${file}`);
    } else if (lane) lanes.set(lane, [...(lanes.get(lane) ?? []), file]);
    else orphans.push(file);
  }
  if (orphans.length)
    throw new Error(`Test files in no lane and not listed with a reason: ${orphans.join(', ')}`);
  return lanes;
}

export function repositoryLanes(root = repoRoot) {
  const selections = readSelections(root);
  const exclusions = readExclusions(selections.read(EXCLUSIONS));
  return { exclusions, lanes: assignLanes(trackedTestFiles(root), selections, exclusions) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { exclusions, lanes } = repositoryLanes();
  for (const [lane, files] of [...lanes].sort()) console.log(`${lane}: ${files.length}`);
  console.log(`listed with a reason: ${exclusions.size}`);
}
