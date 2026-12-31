import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { probeLane } from './e2e-lane-runner-test-fixture.mjs';
import { playwrightReportArgs } from './playwright-lane-evidence.mjs';

const runnerUrl = new URL('../run-e2e-lane.mjs', import.meta.url);
const runner = readFileSync(runnerUrl, 'utf8');
const helper = readFileSync(new URL('run-detached-command.mjs', import.meta.url), 'utf8');
const playwrightConfig = readFileSync(
  new URL('../../apps/web/playwright.config.ts', import.meta.url),
  'utf8'
);
const packageJson = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
);
const smokeDatabase = 'postgresql://postgres:postgres@127.0.0.1:5433/interdomestik_test';
const sharedDatabaseEnv = {
  E2E_DATABASE_URL: 'postgresql://admin@127.0.0.1:5432/interdomestik_test',
  E2E_DATABASE_URL_RLS: 'postgresql://worker@127.0.0.1:5432/interdomestik_test',
};

function probeDatabaseLane(lane, url) {
  return probeLane(lane, {
    platform: 'linux',
    env: {
      TEST_CAPTURE_DATABASE: '1',
      ...sharedDatabaseEnv,
      SMOKE_IDA_DATABASE_URL: url,
    },
  });
}

test('smoke-ida replaces both database URLs for gatekeeper and Playwright', () => {
  for (const url of [smokeDatabase, undefined]) {
    const result = probeDatabaseLane('smoke-ida', url);
    assert.equal(result.status, 0, result.stderr);
    const [gatekeeper, playwright] = result.invocations;
    assert.equal(result.invocations.length, 2);
    assert.equal(gatekeeper.command, 'bash');
    assert.deepEqual(gatekeeper.args, ['scripts/m4-gatekeeper.sh']);
    assert.equal(gatekeeper.SMOKE_IDA_DATABASE_URL, url);
    assert.equal(playwright.command, 'pnpm');
    assert.ok(playwright.args.includes('--project=smoke-ida'));
    for (const invocation of result.invocations) {
      assert.equal(invocation.E2E_DATABASE_URL, url ?? sharedDatabaseEnv.E2E_DATABASE_URL);
      assert.equal(invocation.E2E_DATABASE_URL_RLS, url ?? sharedDatabaseEnv.E2E_DATABASE_URL_RLS);
    }
  }
});

test('every other runner lane retains its database with SMOKE_IDA_DATABASE_URL set', () => {
  const help = spawnSync(process.execPath, [runnerUrl.pathname, '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0, help.stderr);
  const lanes = /^Lanes: (.+)$/mu.exec(help.stderr)?.[1].split(', ');
  assert.ok(
    lanes?.includes('smoke-ida') && lanes.includes('front-door') && lanes.includes('smoke')
  );
  for (const lane of lanes.filter(name => name !== 'smoke-ida')) {
    const result = probeDatabaseLane(lane, smokeDatabase);
    assert.equal(result.status, 0, result.stderr);
    assert.ok(result.invocations.length > 0, lane);
    for (const invocation of result.invocations) {
      assert.equal(invocation.E2E_DATABASE_URL, sharedDatabaseEnv.E2E_DATABASE_URL, lane);
      assert.equal(invocation.E2E_DATABASE_URL_RLS, sharedDatabaseEnv.E2E_DATABASE_URL_RLS, lane);
      if (invocation.command === 'bash')
        assert.equal(invocation.SMOKE_IDA_DATABASE_URL, undefined, lane);
    }
  }
});

test('smoke-ida refuses an empty or non-loopback database before any subprocess', () => {
  for (const url of ['', 'postgresql://fixture-password@db.example.test:5433/interdomestik_test']) {
    const result = probeDatabaseLane('smoke-ida', url);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SMOKE_IDA_DATABASE_URL must be a valid loopback PostgreSQL URL/u);
    assert.doesNotMatch(result.stderr, /fixture-password/u);
    assert.deepEqual(result.invocations, []);
  }
});

test('E2E lane runner delegates subprocess cleanup to the detached command helper', () => {
  assert.match(runner, /ensureLocalTestHosts/);
  assert.match(runner, /import \{ runDetachedCommand \} from '\.\/ci\/run-detached-command\.mjs'/);
  assert.match(runner, /await runDetachedCommand\(command, args, \{ cwd: rootDir, env \}\)/);
});

test('detached command helper terminates active process groups on exit and cancellation', () => {
  assert.match(helper, /detached: true/);
  assert.match(helper, /stdio: \['ignore', 'inherit', 'inherit'\]/);
  assert.match(helper, /process\.platform === 'win32' \? pid : -pid/);
  assert.match(helper, /process\.kill\(target, signal\)/);
  assert.match(helper, /error\?\.code === 'ESRCH'/);
  assert.match(helper, /process\.once\('exit', \(\) => stopActiveProcessGroups\(\)\)/);
  assert.match(helper, /process\.on\(signal, \(\) => \{/);
  assert.match(helper, /stopActiveProcessGroups\(signal\)/);
});

test('root package script exposes the hardened E2E state setup lane', () => {
  assert.equal(packageJson.scripts['e2e:state:setup'], 'node scripts/run-e2e-lane.mjs state');
});

test('PR verification owns the full gate and orchestration never repeats it or RLS', () => {
  const verify = packageJson.scripts['pr:verify'].split(' && ');
  assert.equal(verify.filter(command => command === 'pnpm db:rls:test:required').length, 1);
  assert.equal(verify.filter(command => command === 'pnpm coverage:gate').length, 1);
  assert.equal(packageJson.scripts['e2e:smoke'], 'node scripts/run-e2e-lane.mjs smoke');
  assert.equal(
    verify.filter(command => command === 'node scripts/run-with-default-db-url.mjs pnpm e2e:smoke')
      .length,
    1
  );
  assert.equal(
    verify.filter(command => command === 'node scripts/run-with-default-db-url.mjs pnpm e2e:gate')
      .length,
    1
  );
  assert.ok(!verify.includes('pnpm check:fast'), 'fast feedback is not a substitute for PR proof');
  const orchestrator = readFileSync(
    new URL('../multi-agent/orchestrator.sh', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(orchestrator, /pnpm (?:db:rls:test:required|e2e:gate)/u);
  assert.equal(orchestrator.match(/pnpm security:guard/gu)?.length, 2);
  assert.equal(orchestrator.match(/pnpm pr:verify:hosts/gu)?.length, 2);
  const verifySlice = readFileSync(
    new URL('../multi-agent/verify-slice.sh', import.meta.url),
    'utf8'
  );
  assert.doesNotMatch(verifySlice, /run_gate "e2e-gate"/);
});

test('canonical PR lanes consolidate MK while pilot invocations retain the legacy project', () => {
  // The gate path filter keeps the security specs that GATE_SECURITY_MATCH admits.
  assert.match(runner, /const gatePaths = \['e2e\/gate', 'e2e\/security'\];/u);
  assert.match(runner, /playwrightArgs: \[\.\.\.gatePaths, \.\.\.runnerArgs, \.\.\.projects\]/u);
  assert.match(runner, /pr: gateLane\(\[ksSq, mkContract\], true\)/u);
  assert.match(runner, /'pr-fast': gateLane\(\[ksSq, mkContract\]\)/u);
  assert.match(runner, /gate: gateLane\(\[ksSq, mkMk\], true, fullGateWorkers\)/u);
  assert.match(runner, /'gate-fast': gateLane\(\[ksSq, mkMk\]\)/u);
  assert.match(
    runner,
    /const keepPilotMk =\s*\(laneName === 'pr' \|\| laneName === 'pr-fast'\) &&\s*extraPlaywrightArgs\.some\(arg => arg\.includes\('\/pilot\/'\)\);/u
  );
  assert.match(runner, /if \(keepPilotMk\) lane\.playwrightArgs\.push\(mkMk\)/u);
});

test('split PR gates retain strict fast setup and smoke retains its package arguments', () => {
  assert.match(runner, /const ksSq = '--project=gate-ks-sq';/u);
  assert.match(runner, /const mkContract = '--project=gate-mk-contract';/u);
  assert.match(runner, /'pr-ks': gateLane\(\[ksSq\], true\)/u);
  assert.match(runner, /'pr-mk-contract': gateLane\(\[mkMk\], true\)/u);
  assert.match(runner, /const fastEnv = \{ PW_FAST_GATES: '1' \};/u);
  assert.match(runner, /const strictWorkers = \['--workers=1', \.\.\.strictArgs\];/u);
  assert.match(
    runner,
    /const setupArgs = \['e2e\/setup\.state\.spec\.ts', '--project=setup-ks', '--project=setup-mk'\];/u
  );
  assert.match(
    runner,
    /'pr-smoke': \{\s*gatekeeper: true,\s*playwrightArgs: \['--grep', '@smoke', '--project=ks-sq', '--project=mk-mk', '--workers=1'\],\s*\}/u
  );
});

test('an empty or unknown lane is refused before any preparation runs', () => {
  for (const lane of ['', 'pr-unknown']) {
    const result = spawnSync(process.execPath, [runnerUrl.pathname, lane], {
      encoding: 'utf8',
      // If lane selection ever regressed, the too-short secret would stop the runner at secret
      // validation (exit 1), before host preparation, the doctor or the gatekeeper could run.
      env: {
        PATH: process.env.PATH,
        SKIP_DOCKER_DOCTOR: '1',
        BETTER_AUTH_SECRET: 'too-short',
        E2E_DATABASE_URL: 'postgresql://lane-refusal@db.invalid:5432/refused',
      },
    });
    assert.equal(result.status, 2, JSON.stringify(lane));
    assert.match(result.stderr, /Usage: node scripts\/run-e2e-lane\.mjs <lane>/u);
    assert.match(result.stderr, /pr-ks, pr-mk-contract, pr-smoke/u);
  }
});

test('MK contract and non-pilot MK gate preserve the same effective matches', () => {
  assert.match(playwrightConfig, /const GATE_DEFAULT_MATCH = \['gate\/\*\*\/\*\.spec\.ts'\]/u);
  assert.match(
    playwrightConfig,
    /const GATE_MK_CONTRACT_MATCH = \[[\s\S]*\.\.\.GATE_DEFAULT_MATCH,[\s\S]*\.\.\.GATE_SECURITY_MATCH,[\s\S]*'gate\/seed-contract\.spec\.ts',[\s\S]*'gate\/tenant-resolution\.spec\.ts',[\s\S]*\];/u
  );
  assert.match(
    playwrightConfig,
    /const GATE_MK_TEST_MATCH = RUNNING_PILOT_MATRIX[\s\S]*\? \[\.\.\.GATE_DEFAULT_MATCH, \.\.\.GATE_SECURITY_MATCH, \.\.\.GATE_MK_PILOT_MATCH\][\s\S]*: \[\.\.\.GATE_DEFAULT_MATCH, \.\.\.GATE_SECURITY_MATCH\];/u
  );
});

test('Playwright evidence lanes are isolated without moving legacy default reports', () => {
  assert.match(
    playwrightConfig,
    /const REQUESTED_EVIDENCE_LANE = process\.env\.PW_EVIDENCE_LANE \?\? 'default'/u
  );
  assert.match(playwrightConfig, /case 'default':[\s\S]*case 'pr-gate':[\s\S]*case 'pr-smoke':/u);
  assert.match(playwrightConfig, /case 'default':\s*EVIDENCE_LANE = ''/u);
  assert.match(playwrightConfig, /throw new Error\('PW_EVIDENCE_LANE_INVALID'\)/u);
  assert.match(playwrightConfig, /'test-results', EVIDENCE_LANE/u);
  assert.match(playwrightConfig, /'playwright-report', EVIDENCE_LANE/u);
  assert.match(playwrightConfig, /outputDir: path\.join\(TEST_RESULTS_DIR, 'artifacts'\)/u);
});

test('only safe evidence lanes defer to configured Playwright reporters', () => {
  const defaultArgs = ['--trace=retain-on-failure', '--reporter=line'];
  assert.deepEqual(playwrightReportArgs(undefined), defaultArgs);
  assert.deepEqual(playwrightReportArgs('../unsafe'), defaultArgs);
  assert.deepEqual(playwrightReportArgs('pr-gate'), ['--trace=retain-on-failure']);
  assert.match(runner, /playwrightReportArgs\(process\.env\.PW_EVIDENCE_LANE\)/u);
});

test('root package script serializes CI contracts without dropping files', () => {
  // The shard runner's `all` lane: every active contract file in one serialized runner.
  assert.equal(
    packageJson.scripts['test:ci:contracts'],
    'node scripts/ci/contract-test-shards.mjs all'
  );
  for (const mode of ['core', 'guard-trust', 'parallel']) {
    assert.equal(
      packageJson.scripts[`test:ci:contracts:${mode}`],
      `node scripts/ci/contract-test-shards.mjs ${mode}`
    );
  }
});
