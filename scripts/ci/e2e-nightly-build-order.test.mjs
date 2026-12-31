import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';

// Without a build before the first Playwright step, the web server (scripts/e2e-webserver.sh)
// builds the app lazily inside Playwright's 300 s start timeout, which a cold CI build overruns.
// The early build must see the same inlined public values as that lazy build.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const readText = file => fs.readFileSync(path.join(root, file), 'utf8');
const BUILD_STEP = 'Seed E2E DB and build the app artifact';
const BUILD_PREAMBLE = 'set -euo pipefail\npnpm seed:e2e';
const STRICT_GUARDS = {
  name: 'Strict Rule Guards (golden/gate)',
  run: 'pnpm --filter @interdomestik/web run e2e:guards',
};
const ALLOWED_BEFORE_BUILD = Object.freeze([
  { name: 'Checkout', uses: 'actions/checkout@v5' },
  { name: 'Setup', uses: './.github/actions/setup' },
  { name: 'Generate ephemeral E2E credentials', run: 'bash scripts/ci/export-e2e-credentials.sh' },
  { name: 'DB migrations', run: 'pnpm db:migrate' },
  STRICT_GUARDS,
]);
const PLAYWRIGHT_RUN = /playwright|e2e:state:setup|e2e:gate|test:e2e|test:smoke/u;

function scriptDefault(name) {
  const prefix = `${name}="`;
  const line = readText('scripts/e2e-webserver.sh')
    .split('\n')
    .map(text => text.trim())
    .find(text => text.startsWith(prefix) && text.endsWith('"'));
  assert.ok(line, `scripts/e2e-webserver.sh no longer defines ${name}`);
  return line.slice(prefix.length, -1);
}

function expectedBuildLine() {
  const config = readText('apps/web/playwright.config.ts');
  assert.ok(config.includes("NEXT_PUBLIC_SENTRY_DSN: '',"), 'Sentry DSN must be empty');
  assert.ok(
    config.includes("envOrFallback('NEXT_PUBLIC_PADDLE_ENV', 'sandbox')"),
    'Paddle must default to sandbox'
  );
  assert.ok(
    config.includes(
      String.raw`RAW_PADDLE_ENV.split(/\s+/)[0] === 'production' ? 'production' : 'sandbox';`
    ),
    'Playwright must retain the Paddle normalization expression'
  );
  assert.ok(
    config.includes('process.env.NEXT_PUBLIC_PADDLE_ENV = NORMALIZED_PADDLE_ENV;'),
    'Playwright must assign the normalized Paddle environment'
  );
  return [
    'env -u PLAYWRIGHT -u INTERDOMESTIK_AUTOMATED',
    `NEXT_PUBLIC_SUPABASE_URL=${scriptDefault('LOCAL_SUPABASE_URL')}`,
    `NEXT_PUBLIC_SUPABASE_ANON_KEY=${scriptDefault('LOCAL_SUPABASE_ANON_KEY')}`,
    'NEXT_PUBLIC_PADDLE_ENV=sandbox',
    'NEXT_PUBLIC_SENTRY_DSN=',
    'pnpm --filter @interdomestik/web run build:ci',
  ].join(' ');
}

function buildOrderViolation(workflow, buildLine) {
  const steps = workflow?.jobs?.e2e?.steps ?? [];
  const buildIndex = steps.findIndex(step => step?.name === BUILD_STEP);
  if (buildIndex === -1) return 'missing-build-step';
  const { if: condition, run } = steps[buildIndex];
  if (condition !== undefined) return 'build-not-on-every-shard';
  if (
    typeof run !== 'string' ||
    run
      .split('\n')
      .map(line => line.trim())
      .filter(Boolean)
      .join('\n') !== `${BUILD_PREAMBLE}\n${buildLine}`
  )
    return 'build-step-not-exact';
  if (
    buildIndex !== ALLOWED_BEFORE_BUILD.length ||
    ALLOWED_BEFORE_BUILD.some(({ name, run, uses }, index) => {
      const step = steps[index];
      return step?.name !== name || step.run !== run || step.uses !== uses;
    })
  )
    return 'unexpected-step-before-build';
  const after = steps.slice(buildIndex + 1);
  return after.some(step => PLAYWRIGHT_RUN.test(step?.run ?? '')) ? null : 'no-playwright-steps';
}

const BUILD_LINE = 'pnpm --filter @interdomestik/web run build:ci';
const build = { name: BUILD_STEP, run: `${BUILD_PREAMBLE}\n${BUILD_LINE}\n` };
const gate = { name: 'E2E Gate', run: 'pnpm --filter @interdomestik/web run e2e:gate' };
const authState = {
  name: 'Auth state',
  run: 'pnpm --filter @interdomestik/web test:e2e -- e2e/setup.state.spec.ts',
};
const violation = (steps, predecessors = ALLOWED_BEFORE_BUILD) =>
  buildOrderViolation({ jobs: { e2e: { steps: [...predecessors, ...steps] } } }, BUILD_LINE);

test('Nightly E2E builds the app, as the lazy web-server build would, before every Playwright step', () => {
  const workflow = yaml.load(readText('.github/workflows/e2e-nightly.yml'));
  const { env, steps } = workflow.jobs.e2e;
  assert.ok(
    !Object.hasOwn(env ?? {}, 'NEXT_PUBLIC_PADDLE_ENV'),
    'Nightly E2E must use the default Paddle environment'
  );
  assert.equal(buildOrderViolation(workflow, expectedBuildLine()), null);
  assert.ok(steps.filter(step => PLAYWRIGHT_RUN.test(step.run ?? '')).length >= 4);
});

test('Nightly requests no reuse and derives the managed server login for office fixtures', () => {
  const workflow = yaml.load(readText('.github/workflows/e2e-nightly.yml'));
  const job = workflow.jobs.e2e;
  for (const scope of [workflow, job, ...job.steps]) {
    assert.equal(scope.env?.PW_REUSE_SERVER, undefined);
  }
  // Use the workflow's disposable service defaults, with no inherited database settings.
  const defaults = Object.fromEntries(
    Object.entries({ ...workflow.env, ...job.env }).map(([key, value]) => [
      key,
      /'([^']+)' \}\}$/u.exec(value)?.[1] ?? value,
    ])
  );
  const probe = `
    const assert = require('node:assert/strict');
    const { resolveE2eRuntimeUrl } = require('../../scripts/e2e-runtime-role.mjs');
    // Loading the real config calls configureE2eDatabaseEnv before selecting the server.
    assert.ok(!process.env.E2E_SERVER_DATABASE_URL_RLS);
    const { webServer } = require('./playwright.config.ts').default;
    const { requireOfficeDatabase } = require('./e2e/gate/office-mk-document.fixture.ts');
    const env = process.env;
    const runtime = resolveE2eRuntimeUrl(env.E2E_DATABASE_URL);
    assert.ok(env.E2E_SERVER_DATABASE_URL_RLS === runtime, 'missing or mismatched runtime login');
    assert.equal(webServer.reuseExistingServer, false);
    assert.ok(webServer.command.startsWith(
      'E2E_DATABASE_URL_RLS="$E2E_SERVER_DATABASE_URL_RLS" ' +
      'DATABASE_URL_RLS="$E2E_SERVER_DATABASE_URL_RLS" REQUIRE_RLS_INTEGRATION=1 bash '
    ));
    assert.ok(webServer.command.endsWith('/scripts/e2e-webserver.sh'));
    assert.ok(env.DATABASE_URL_RLS === env.E2E_DATABASE_URL_RLS);
    const check = () => requireOfficeDatabase(env.NEXT_PUBLIC_APP_URL);
    assert.ok(check() === env.E2E_DATABASE_URL);
    env.E2E_SERVER_DATABASE_URL_RLS = runtime.replace('127.0.0.1', 'db.example.test');
    assert.throws(check, /loopback app and disposable database logins/);
    env.E2E_SERVER_DATABASE_URL_RLS = env.DATABASE_URL;
    assert.throws(check, /distinct server logins/);
  `;
  const run = spawnSync(process.execPath, ['--import', 'tsx', '-e', probe], {
    cwd: path.join(root, 'apps/web'),
    env: { PATH: process.env.PATH, ...defaults },
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
});

const SMOKE_CONDITION = '${{ !cancelled() && matrix.shardIndex == 1 }}';
const SMOKE_IDA_DB = 'interdomestik_test_smoke_ida';
const SMOKE_IDA_URL = 'postgresql://postgres:postgres@127.0.0.1:5433/interdomestik_test_smoke_ida';
const DB_URL_KEYS = [
  'DATABASE_URL',
  'DATABASE_URL_RLS',
  'E2E_DATABASE_URL',
  'E2E_DATABASE_URL_RLS',
];

function nightlyJob() {
  return yaml.load(readText('.github/workflows/e2e-nightly.yml')).jobs.e2e;
}

function assertSmokeIda(job) {
  const { steps, services } = job;
  const smokeIndex = steps.findIndex(step => step.name === 'E2E Smoke');
  assert.ok(smokeIndex >= 0, 'missing E2E Smoke');
  const smokeIda = steps[smokeIndex + 1];
  assert.equal(smokeIda?.name, 'E2E Smoke IDA', 'E2E Smoke IDA must follow E2E Smoke');
  assert.equal(smokeIda.run, 'node scripts/run-e2e-lane.mjs smoke-ida');
  assert.equal(smokeIda.if, SMOKE_CONDITION, 'E2E Smoke IDA must run after an earlier failure');
  for (const key of DB_URL_KEYS) assert.ok(smokeIda.env?.[key] === SMOKE_IDA_URL, key);
  assert.deepEqual(Object.keys(smokeIda.env).sort(), [...DB_URL_KEYS].sort());

  const { postgres, postgres_smoke_ida: smokeDb } = services;
  assert.ok(smokeDb, 'missing postgres_smoke_ida service');
  assert.equal(smokeDb.image, postgres.image, 'smoke database image must match the primary image');
  assert.deepEqual(smokeDb.env, {
    POSTGRES_USER: 'postgres',
    POSTGRES_PASSWORD: 'postgres',
    POSTGRES_DB: SMOKE_IDA_DB,
  });
  assert.deepEqual(smokeDb.ports, ['5433:5432']);
  assert.equal(smokeDb.options, postgres.options.replace('interdomestik_test', SMOKE_IDA_DB));
}

test('Nightly smoke-ida runs in its own step against its own PostgreSQL service', () => {
  assertSmokeIda(nightlyJob());
});

test('Nightly smoke-ida rejects the shared database and each missing or misrouted URL', () => {
  const job = nightlyJob();
  const step = job.steps.find(step => step.name === 'E2E Smoke IDA');
  assert.ok(step, 'missing E2E Smoke IDA');
  const env = step.env;
  const shared = 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test';
  const wrongPort = SMOKE_IDA_URL.replace(':5433/', ':5432/');
  step.env = Object.fromEntries(DB_URL_KEYS.map(key => [key, shared]));
  assert.throws(() => assertSmokeIda(job), { message: /^DATABASE_URL$/u });
  for (const key of DB_URL_KEYS) {
    step.env = { ...env };
    delete step.env[key];
    const mismatch = { message: key };
    assert.throws(() => assertSmokeIda(job), mismatch);
    step.env[key] = wrongPort;
    assert.throws(() => assertSmokeIda(job), mismatch);
  }
});

test('Nightly smoke-ida rejects a lost condition, missing service or different image', () => {
  const job = nightlyJob();
  const step = job.steps.find(step => step.name === 'E2E Smoke IDA');
  assert.ok(step, 'missing E2E Smoke IDA');
  delete step.if;
  assert.throws(() => assertSmokeIda(job), /must run after an earlier failure/u);
  step.if = SMOKE_CONDITION;

  const service = job.services.postgres_smoke_ida;
  delete job.services.postgres_smoke_ida;
  assert.throws(() => assertSmokeIda(job), /missing postgres_smoke_ida service/u);
  job.services.postgres_smoke_ida = { ...service, image: 'postgres:17' };
  assert.throws(() => assertSmokeIda(job), /smoke database image must match/u);
});

test('Nightly smoke saves both earlier results and still runs front-door after a failure', () => {
  const step = nightlyJob().steps.find(step => step.name === 'E2E Smoke');
  assert.equal(step?.if, SMOKE_CONDITION);
  assert.equal(step.env, undefined);
  for (const [smokeStatus, frontDoorStatus] of [
    [0, 0],
    [1, 0],
    [0, 1],
  ]) {
    const run = spawnSync('/bin/bash', ['-e', '-s'], {
      input: `
        pnpm() { printf 'pnpm %s\\n' "$*"; return "$SMOKE_STATUS"; }
        node() { printf 'node %s\\n' "$*"; return "$FRONT_DOOR_STATUS"; }
        ${step.run}
      `,
      env: {
        PATH: '',
        SMOKE_STATUS: String(smokeStatus),
        FRONT_DOOR_STATUS: String(frontDoorStatus),
      },
      encoding: 'utf8',
    });
    assert.ifError(run.error);
    assert.equal(run.status, smokeStatus || frontDoorStatus, run.stderr);
    assert.deepEqual(run.stdout.trim().split('\n'), [
      'pnpm --filter @interdomestik/web run test:smoke',
      'node scripts/run-e2e-lane.mjs front-door',
    ]);
  }
});

test('Nightly build order refuses a missing, partial, late or shard-limited build', () => {
  assert.equal(buildOrderViolation(undefined, BUILD_LINE), 'missing-build-step');
  assert.equal(violation([gate]), 'missing-build-step');
  assert.equal(
    violation([{ ...build, if: 'matrix.shardIndex == 1' }, gate]),
    'build-not-on-every-shard'
  );
  for (const run of [
    '',
    `# ${BUILD_LINE}`,
    'pnpm --filter @interdomestik/web run build',
    `${BUILD_PREAMBLE}\n${authState.run}\n${BUILD_LINE}`,
    `${BUILD_PREAMBLE}\nif [[ "$SHARD" == 1 ]]; then\n  ${BUILD_LINE}\nfi`,
  ]) {
    assert.equal(violation([{ ...build, run }, gate]), 'build-step-not-exact', run);
  }
  assert.equal(violation([build]), 'no-playwright-steps');
  assert.equal(violation([build, authState]), null);
  assert.equal(violation([build, gate]), null);
});

test('Nightly build order requires the exact predecessor steps in order', () => {
  const [checkout, setup, ...remaining] = ALLOWED_BEFORE_BUILD;
  const smoke = 'pnpm --filter @interdomestik/web run e2e:smoke';
  const guardsWithSmoke = { ...STRICT_GUARDS, run: `${STRICT_GUARDS.run}\n${smoke}` };
  assert.equal(violation([gate, build]), 'unexpected-step-before-build');
  assert.equal(violation([authState, build, gate]), 'unexpected-step-before-build');
  assert.equal(
    violation([build, gate], [setup, checkout, ...remaining]),
    'unexpected-step-before-build'
  );
  assert.equal(
    violation([build, gate], [...ALLOWED_BEFORE_BUILD.slice(0, -1), guardsWithSmoke]),
    'unexpected-step-before-build'
  );
});
