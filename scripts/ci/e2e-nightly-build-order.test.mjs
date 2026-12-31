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

function nightlySmokeStep() {
  const workflow = yaml.load(readText('.github/workflows/e2e-nightly.yml'));
  const step = workflow.jobs.e2e.steps.find(step => step.name === 'E2E Smoke');
  assert.equal(step?.if, '${{ !cancelled() && matrix.shardIndex == 1 }}');
  return step;
}

function runNightlySmoke({ external = 'false', earlierStatus = '0', createStatus = '0' } = {}) {
  return spawnSync('/bin/bash', ['-e', '-s'], {
    input: `
      trace_lane() {
        printf '%s|%s|%s|%s|%s\n' "$*" "$DATABASE_URL" "$DATABASE_URL_RLS" "$E2E_DATABASE_URL" "$E2E_DATABASE_URL_RLS"
      }
      pnpm() { trace_lane pnpm "$@"; return "$EARLIER_STATUS"; }
      node() { trace_lane node "$@"; }
      docker() { printf 'docker %s\n' "$*"; return "$CREATE_STATUS"; }
      ${nightlySmokeStep().run}
    `,
    env: {
      PATH: '',
      DATABASE_URL: 'shared-admin',
      DATABASE_URL_RLS: 'shared-rls',
      E2E_DATABASE_URL: 'shared-e2e-admin',
      E2E_DATABASE_URL_RLS: 'shared-e2e-rls',
      SMOKE_IDA_EXTERNAL_DATABASE: external,
      SMOKE_IDA_POSTGRES_CONTAINER: 'job-postgres',
      EARLIER_STATUS: earlierStatus,
      CREATE_STATUS: createStatus,
    },
    encoding: 'utf8',
  });
}

const sharedUrls = '|shared-admin|shared-rls|shared-e2e-admin|shared-e2e-rls';
const earlierSmokeCalls = [
  `pnpm --filter @interdomestik/web run test:smoke${sharedUrls}`,
  `node scripts/run-e2e-lane.mjs front-door${sharedUrls}`,
];
const createSmokeDb =
  'docker exec job-postgres createdb --username=postgres --template=template0 interdomestik_test_smoke_ida';

test('Nightly smoke-ida alone uses the newly created service database after either earlier result', () => {
  const url = 'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test_smoke_ida';
  const smokeUrls = ('|' + url).repeat(4);
  for (const earlierStatus of ['0', '1']) {
    const run = runNightlySmoke({ earlierStatus });
    assert.ifError(run.error);
    assert.equal(run.status, Number(earlierStatus), run.stderr);
    assert.deepEqual(run.stdout.trim().split('\n'), [
      ...earlierSmokeCalls,
      createSmokeDb,
      `node scripts/run-e2e-lane.mjs smoke-ida${smokeUrls}`,
    ]);
  }
});

test('Nightly fails smoke-ida closed on an external target or failed database creation', () => {
  const { env } = nightlySmokeStep();
  assert.equal(env?.SMOKE_IDA_EXTERNAL_DATABASE, "${{ secrets.E2E_DATABASE_URL != '' }}");
  assert.equal(env?.SMOKE_IDA_POSTGRES_CONTAINER, '${{ job.services.postgres.id }}');
  const external = runNightlySmoke({ external: 'true' });
  assert.equal(external.status, 1, external.stderr);
  assert.deepEqual(external.stdout.trim().split('\n'), earlierSmokeCalls);
  assert.equal(external.stderr.trim(), '::error::smoke-ida requires the job PostgreSQL service.');

  const failedCreate = runNightlySmoke({ createStatus: '1' });
  assert.equal(failedCreate.status, 1, failedCreate.stderr);
  assert.deepEqual(failedCreate.stdout.trim().split('\n'), [...earlierSmokeCalls, createSmokeDb]);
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
