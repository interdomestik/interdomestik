import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { probeLane } from './e2e-lane-runner-test-fixture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readText = file => fs.readFileSync(path.join(root, file), 'utf8');

const SMOKE_CONDITION = '${{ !cancelled() && matrix.shardIndex == 1 }}';
const SMOKE_IDA_URL = 'postgresql://postgres:postgres@127.0.0.1:5433/interdomestik_test';
const SHARED_URL = 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test';
const SMOKE_RUN = [
  'failed=0',
  'pnpm --filter @interdomestik/web run test:smoke || failed=1',
  'node scripts/run-e2e-lane.mjs front-door || failed=1',
  'node scripts/run-e2e-lane.mjs smoke-ida || failed=1',
  'exit "$failed"',
  '',
].join('\n');

function nightlyWorkflow() {
  return yaml.load(readText('.github/workflows/e2e-nightly.yml'));
}

function smokeStep(job) {
  return job.steps.find(step => step.name === 'E2E Smoke');
}

function assertSmokeIda(workflow) {
  const job = workflow.jobs.e2e;
  const { steps, services } = job;
  const smoke = smokeStep(job);
  assert.equal(steps.length, 12, 'Nightly step count must stay at the base count');
  assert.equal(smoke?.run, SMOKE_RUN);
  assert.equal(smoke.if, SMOKE_CONDITION, 'E2E Smoke must run after an earlier failure');
  assert.ok(
    smoke.env?.SMOKE_IDA_DATABASE_URL === SMOKE_IDA_URL,
    'SMOKE_IDA_DATABASE_URL must use port 5433'
  );
  assert.deepEqual(Object.keys(smoke.env), ['SMOKE_IDA_DATABASE_URL']);
  for (const scope of [workflow, job, ...steps.filter(step => step !== smoke)]) {
    assert.equal(scope.env?.SMOKE_IDA_DATABASE_URL, undefined, 'dedicated URL is smoke-step only');
  }

  const { postgres, postgres_smoke_ida: smokeDb } = services;
  assert.ok(smokeDb, 'missing postgres_smoke_ida service');
  assert.equal(smokeDb.image, postgres.image, 'smoke database image must match the primary image');
  assert.deepEqual(smokeDb.env, {
    POSTGRES_USER: 'postgres',
    POSTGRES_PASSWORD: 'postgres',
    POSTGRES_DB: 'interdomestik_test',
  });
  assert.deepEqual(postgres.ports, ['5432:5432']);
  assert.deepEqual(smokeDb.ports, ['5433:5432']);
  assert.match(smokeDb.options, /pg_isready -U postgres -d interdomestik_test"/u);
  assert.equal(smokeDb.options, postgres.options);
}

test('Nightly smoke-ida gets a separate PostgreSQL service within the existing smoke step', () => {
  assertSmokeIda(nightlyWorkflow());
});

test('Nightly smoke-ida rejects a lost condition, missing service or different image', () => {
  const workflow = nightlyWorkflow();
  const job = workflow.jobs.e2e;
  const step = smokeStep(job);
  delete step.if;
  assert.throws(() => assertSmokeIda(workflow), /must run after an earlier failure/u);
  step.if = SMOKE_CONDITION;

  const service = job.services.postgres_smoke_ida;
  delete job.services.postgres_smoke_ida;
  assert.throws(() => assertSmokeIda(workflow), /missing postgres_smoke_ida service/u);
  job.services.postgres_smoke_ida = { ...service, image: 'postgres:17' };
  assert.throws(() => assertSmokeIda(workflow), /smoke database image must match/u);
});

test('Nightly smoke-ida rejects a lost URL, shared port, or URL in another scope', () => {
  const workflow = nightlyWorkflow();
  const job = workflow.jobs.e2e;
  const step = smokeStep(job);
  delete step.env.SMOKE_IDA_DATABASE_URL;
  assert.throws(() => assertSmokeIda(workflow), /SMOKE_IDA_DATABASE_URL must use port 5433/u);
  step.env.SMOKE_IDA_DATABASE_URL = SHARED_URL;
  assert.throws(() => assertSmokeIda(workflow), /SMOKE_IDA_DATABASE_URL must use port 5433/u);
  step.env.SMOKE_IDA_DATABASE_URL = SMOKE_IDA_URL;
  job.env.SMOKE_IDA_DATABASE_URL = SMOKE_IDA_URL;
  assert.throws(() => assertSmokeIda(workflow), /dedicated URL is smoke-step only/u);
  delete job.env.SMOKE_IDA_DATABASE_URL;
  job.services.postgres_smoke_ida.ports = ['5432:5432'];
  assert.throws(() => assertSmokeIda(workflow), /5433:5432/u);
});

function copyDatabaseProbe(copy, script, stopBefore, output) {
  const source = readText(script);
  const end = source.indexOf(stopBefore);
  assert.ok(end > 0, `missing safe probe boundary in ${script}`);
  fs.writeFileSync(path.join(copy, script), source.slice(0, end) + output);
}

function prepareDatabaseProbe(copy) {
  fs.mkdirSync(path.join(copy, 'scripts'));
  fs.mkdirSync(path.join(copy, 'apps/web'), { recursive: true });
  for (const file of [
    'scripts/node-guard.sh',
    'scripts/e2e-port-guard.sh',
    'scripts/e2e-load-env.sh',
    'apps/web/playwright.config.ts',
    'apps/web/playwright-database-env.ts',
    'apps/web/playwright-network.ts',
  ]) {
    fs.copyFileSync(path.join(root, file), path.join(copy, file));
  }
  for (const dir of ['node_modules', 'apps/web/e2e', 'apps/web/node_modules']) {
    fs.symlinkSync(path.join(root, dir), path.join(copy, dir), 'dir');
  }
  const envFile = ['E2E_DATABASE_URL', 'E2E_DATABASE_URL_RLS', 'DATABASE_URL', 'DATABASE_URL_RLS']
    .map(key => `${key}=${SHARED_URL}\n`)
    .join('');
  for (const file of ['.env', '.env.local', 'apps/web/.env.local']) {
    fs.writeFileSync(path.join(copy, file), envFile);
  }
  // Run real shell resolution and URL validation, stopping before any DB or server operation.
  const runtimeUrlModule = path.join(root, 'packages/database/src/testing/e2e-runtime-url.cjs');
  fs.writeFileSync(
    path.join(copy, 'scripts/e2e-runtime-role-cli.mjs'),
    `
    import { assertE2eRuntimeTarget, resolveE2eRuntimeUrl } from ${JSON.stringify(runtimeUrlModule)};
    const url = process.env.E2E_DATABASE_URL;
    assertE2eRuntimeTarget(url);
    if (process.argv.includes('--print-url')) {
      process.stdout.write(resolveE2eRuntimeUrl(url, process.env.E2E_SERVER_DATABASE_URL_RLS));
    }
  `
  );
  const printDatabase = `printf '%s\\n' "$DATABASE_URL" "$DATABASE_URL_RLS"\n`;
  copyDatabaseProbe(copy, 'scripts/m4-gatekeeper.sh', 'ensure_disk_space() {', printDatabase);
  copyDatabaseProbe(copy, 'scripts/e2e-webserver.sh', 'echo "E2E webserver env:"', printDatabase);
}

test('Gatekeeper, Playwright and the managed web server keep smoke-ida on its selected cluster with a conflicting .env.local', t => {
  const job = nightlyWorkflow().jobs.e2e;
  const { SMOKE_IDA_DATABASE_URL } = smokeStep(job).env;
  const copy = fs.mkdtempSync(path.join(tmpdir(), 'smoke-ida-env-'));
  t.after(() => fs.rmSync(copy, { recursive: true, force: true }));
  prepareDatabaseProbe(copy);
  const probe = `
    const assert = require('node:assert/strict');
    const { execSync } = require('node:child_process');
    const env = process.env;
    const probePort = env.TEST_DATABASE_PORT;
    const config = require('./playwright.config.ts').default;
    const smoke = config.projects.find(project => project.name === 'smoke-ida');
    assert.deepEqual(smoke.dependencies, ['setup-ida-ks']);
    assert.ok(smoke.use.baseURL.startsWith('http://ida.'));
    assert.equal(config.webServer.reuseExistingServer, false);
    assert.ok(config.webServer.command.startsWith(
      'E2E_DATABASE_URL_RLS="$E2E_SERVER_DATABASE_URL_RLS" ' +
      'DATABASE_URL_RLS="$E2E_SERVER_DATABASE_URL_RLS" REQUIRE_RLS_INTEGRATION=1 bash '
    ));
    assert.ok(config.webServer.command.endsWith('/scripts/e2e-webserver.sh'));
    for (const name of ['DATABASE_URL', 'DATABASE_URL_RLS', 'E2E_SERVER_DATABASE_URL_RLS']) {
      const url = new URL(env[name]);
      assert.equal(url.hostname, '127.0.0.1');
      assert.equal(url.port, probePort, name);
      assert.equal(url.pathname, '/interdomestik_test');
      assert.equal(url.username, name.startsWith('E2E_SERVER') ? 'interdomestik_e2e_runtime' : 'postgres');
    }
    const serverUrls = execSync(config.webServer.command, { encoding: 'utf8' }).trim().split('\\n');
    assert.deepEqual(serverUrls, [env.DATABASE_URL, env.E2E_SERVER_DATABASE_URL_RLS]);
  `;
  for (const [override, port] of [
    [SMOKE_IDA_DATABASE_URL, '5433'],
    [undefined, '5432'],
  ]) {
    const lane = probeLane('smoke-ida', {
      platform: 'linux',
      hosted: true,
      env: {
        TEST_CAPTURE_DATABASE: '1',
        E2E_DATABASE_URL: SHARED_URL,
        E2E_DATABASE_URL_RLS: SHARED_URL,
        SMOKE_IDA_DATABASE_URL: override,
      },
    });
    assert.equal(lane.status, 0, lane.stderr);
    const [gatekeeper, playwright] = lane.invocations;
    const env = {
      PATH: process.env.PATH,
      CI: '1',
      PLAYWRIGHT: '1',
      SKIP_NODE_GUARD: '1',
      BETTER_AUTH_SECRET: 'fixture-value-for-lane-contract-tests-only',
      DATABASE_URL: SHARED_URL,
      DATABASE_URL_RLS: SHARED_URL,
    };
    const run = spawnSync(process.execPath, ['--import', 'tsx', '-e', probe], {
      cwd: path.join(copy, 'apps/web'),
      env: {
        ...env,
        E2E_DATABASE_URL: playwright.E2E_DATABASE_URL,
        E2E_DATABASE_URL_RLS: playwright.E2E_DATABASE_URL_RLS,
        TEST_DATABASE_PORT: port,
      },
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stderr);
    const reset = spawnSync('/bin/bash', gatekeeper.args, {
      cwd: copy,
      env: {
        ...env,
        SMOKE_IDA_DATABASE_URL: gatekeeper.SMOKE_IDA_DATABASE_URL,
        E2E_DATABASE_URL: gatekeeper.E2E_DATABASE_URL,
        E2E_DATABASE_URL_RLS: gatekeeper.E2E_DATABASE_URL_RLS,
      },
      encoding: 'utf8',
    });
    assert.equal(reset.status, 0, reset.stderr);
    assert.deepEqual(
      reset.stdout.trim().split('\n').slice(-2),
      [playwright.E2E_DATABASE_URL, playwright.E2E_DATABASE_URL_RLS],
      'gatekeeper must reset the cluster Playwright uses'
    );
  }
});

test('Nightly smoke saves all three results and runs each lane after an earlier failure', () => {
  const step = smokeStep(nightlyWorkflow().jobs.e2e);
  for (const [smokeStatus, frontDoorStatus, smokeIdaStatus] of [
    [0, 0, 0],
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ]) {
    const run = spawnSync('/bin/bash', ['-e', '-s'], {
      input: `
        pnpm() { printf 'pnpm %s\\n' "$*"; return "$SMOKE_STATUS"; }
        node() {
          printf 'node %s\\n' "$*"
          if [[ "$2" == front-door ]]; then return "$FRONT_DOOR_STATUS"; fi
          return "$SMOKE_IDA_STATUS"
        }
        ${step.run}
      `,
      env: {
        PATH: '',
        SMOKE_STATUS: String(smokeStatus),
        FRONT_DOOR_STATUS: String(frontDoorStatus),
        SMOKE_IDA_STATUS: String(smokeIdaStatus),
      },
      encoding: 'utf8',
    });
    assert.ifError(run.error);
    assert.equal(run.status, smokeStatus || frontDoorStatus || smokeIdaStatus, run.stderr);
    assert.deepEqual(run.stdout.trim().split('\n'), [
      'pnpm --filter @interdomestik/web run test:smoke',
      'node scripts/run-e2e-lane.mjs front-door',
      'node scripts/run-e2e-lane.mjs smoke-ida',
    ]);
  }
});
