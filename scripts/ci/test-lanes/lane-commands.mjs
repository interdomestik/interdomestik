import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { readInvocations } from '../db-lanes/coverage-lane.mjs';
import { LANE_STEPS, readLaneRuns } from './lane-steps.mjs';
import { checkWays } from './way.mjs';

export const repoRoot = resolve(import.meta.dirname, '../../..');
export const TEST_FILE = /\.(?:test|spec|evidence|witness|vitest)\.[cm]?[jt]sx?$|\.test\.sh$/u;
export const NODE_GUARD = 'scripts/tests/node-guard.test.sh';

// Expected run text for each step. The others are read below.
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
  browser: 'node scripts/ci/test-lanes/run.mjs browser --shard="$SHARD"',
  oneDoor: [
    [
      'failed=0',
      'pnpm --filter @interdomestik/web run test:smoke || failed=1',
      'node scripts/run-e2e-lane.mjs front-door || failed=1',
      'exit "$failed"',
    ].join('\n'),
    'node scripts/run-e2e-lane.mjs smoke-ida',
  ],
  laneContracts: 'node --test scripts/ci/test-lanes/*.test.mjs',
  tools: 'node scripts/ci/test-lanes/run.mjs tools',
  nodeGuard: `bash ${NODE_GUARD}`,
  helpers: 'pnpm --filter @interdomestik/web exec vitest run --config vitest.e2e.config.ts',
};
const PLAYWRIGHT = 'pnpm --filter @interdomestik/web exec playwright test ';
// Anything else, such as --list, could end the command without a case.
const PLAYWRIGHT_WORD = /^(?:e2e\/[\w./-]+\.spec\.ts|--(?:project|workers)=[\w-]+)$/u;

// The arguments of the lanes in run-e2e-lane.mjs, with the text that defines each there.
export const LANE_DEFINITIONS = {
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

// Standalone callers require all commands. The inventory can still list unaffected lanes.
export function laneCommands(read, ways = checkWays(repoRoot, read)) {
  if (ways.errors.length) throw new Error(ways.errors.join('\n'));
  return readCommands(read, ways.blocked);
}

function readStrict(command) {
  if (!command) return [];
  const [shell, ...lines] = command.split('\n');
  const strict = lines.map(line =>
    line.startsWith(PLAYWRIGHT) ? line.slice(PLAYWRIGHT.length).split(' ') : ['']
  );
  if (
    shell !== 'set -euo pipefail' ||
    !strict.length ||
    !strict.flat().every(word => PLAYWRIGHT_WORD.test(word))
  )
    throw new Error('the strict browser step holds another command than playwright test');
  return strict;
}

export function readCommands(read, blocked) {
  const commands = {};
  for (const [lane, { file }] of Object.entries(LANE_STEPS)) {
    if (blocked.has(lane)) continue;
    commands[lane] = readLaneRuns(read, lane);
    const expected = COMMANDS[lane];
    if (expected !== undefined && !isDeepStrictEqual(commands[lane], [expected].flat()))
      throw new Error(
        `.github/workflows/${file}: ${lane} no longer runs ${JSON.stringify(expected)}`
      );
  }

  const { scripts } = JSON.parse(read('package.json'));
  const web = JSON.parse(read('apps/web/package.json')).scripts;
  const runner = read('scripts/run-e2e-lane.mjs');
  if (scripts['test:ci:contracts:parallel'] !== 'node scripts/ci/contract-test-shards.mjs parallel')
    throw new Error('test:ci:contracts:parallel is not the contract runner');
  if (web['e2e:guards'] !== 'cd ../.. && bash scripts/e2e-strict-guards.sh')
    throw new Error('e2e:guards is not the guard script');
  const definitions = [
    "const ksSq = '--project=gate-ks-sq';",
    "'pr-ks': gateLane([ksSq], true)",
    "const gatePaths = ['e2e/gate', 'e2e/security'];",
    'playwrightArgs: [...gatePaths, ...runnerArgs, ...projects]',
    "const smokeIda = '--project=smoke-ida';",
    ...Object.values(LANE_DEFINITIONS).map(({ text }) => text),
  ];
  for (const text of definitions)
    if (!runner.replace(/\s+/gu, ' ').includes(text))
      throw new Error(`run-e2e-lane.mjs no longer defines ${text}`);

  const strict = readStrict(commands.strict?.[0]);
  const coverage = commands.coverage?.[0];
  const invocations = coverage ? readInvocations({ run: coverage }, scripts) : [];
  if (commands.coverage && !invocations.length)
    throw new Error('cannot read what the coverage gate runs');
  const [release, option, ...releaseGate] = scripts['test:release-gate'].split(' ');
  if (release !== 'tsx' || option !== '--test' || !releaseGate.every(file => TEST_FILE.test(file)))
    throw new Error('cannot read what the release gate runs');
  return { invocations, releaseGate, strict };
}
