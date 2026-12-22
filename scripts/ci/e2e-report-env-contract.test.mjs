import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { resolveE2eRuntimeUrl } from '../e2e-runtime-role.mjs';

const WEB_DIR = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const RUNTIME_URL =
  'postgresql://interdomestik_e2e_runtime:canary-runtime-pass@127.0.0.1:5432/interdomestik_test';
// Credential-bearing inputs of the E2E lanes, plus an unlisted name that only a spread can copy.
const CANARIES = {
  ZZ_UNLISTED_INHERITED: 'canary-unlisted',
  BETTER_AUTH_SECRET: 'canary-auth-secret-0123456789abcdef',
  PADDLE_API_KEY: 'canary-paddle-api',
  PADDLE_WEBHOOK_SECRET_KEY: 'canary-paddle-webhook',
  DATABASE_URL: 'postgresql://setup:canary-db-pass@127.0.0.1:5432/interdomestik_test',
  E2E_DATABASE_URL: 'postgresql://setup:canary-e2e-pass@127.0.0.1:5432/interdomestik_test',
  E2E_DATABASE_URL_RLS: 'postgresql://setup:canary-e2e-rls-pass@127.0.0.1:5432/interdomestik_test',
  E2E_SERVER_DATABASE_URL_RLS: RUNTIME_URL,
  E2E_PASSWORD: 'canary-e2e-password',
  E2E_API_SECRET: 'canary-e2e-api-secret',
  OTP_RATE_LIMIT_HMAC_SECRET: 'canary-otp-secret',
  GH_LOOKUP_TOKEN: 'canary-gh-token',
};
const CANARY_PART = /canary-[\w-]+/u;
const SECRET_PARTS = Object.values(CANARIES).map(value => CANARY_PART.exec(value)[0]);
// Loads a config the way the JSON reporter receives it and prints only which canaries leaked.
const PROBE = `
const loaded = await import(process.argv[1]);
const config = loaded.default?.default ?? loaded.default;
const serialized = JSON.stringify(config);
const secrets = JSON.parse(process.env.REPORT_PROBE_SECRETS);
console.log('REPORT_PROBE ' + JSON.stringify({
  command: config.webServer?.command ?? null,
  envKeys: Object.keys(config.webServer?.env ?? {}),
  leaked: secrets.filter(secret => serialized.includes(secret)),
  hasRuntime: Boolean(process.env.E2E_SERVER_DATABASE_URL_RLS),
  runtimeMatches: process.env.E2E_SERVER_DATABASE_URL_RLS === process.env.REPORT_PROBE_RUNTIME,
  setupRetained: process.env.DATABASE_URL_RLS === process.env.E2E_DATABASE_URL_RLS,
}));`;

function probeEnv(overrides = {}, expectedRuntime = RUNTIME_URL) {
  const driverEnv = Object.fromEntries(
    Object.keys(process.env)
      .filter(name => name.startsWith('PG'))
      .map(name => [name, ''])
  );
  return {
    ...process.env,
    ...driverEnv,
    ...CANARIES,
    PW_EXTERNAL_SERVER: '0',
    PW_REUSE_SERVER: '0',
    PW_FAST_GATES: '0',
    SUPABASE_URL: '',
    NEXT_PUBLIC_SUPABASE_URL: '',
    VERCEL_ENV: '',
    REPORT_PROBE_RUNTIME: expectedRuntime,
    REPORT_PROBE_SECRETS: JSON.stringify([...SECRET_PARTS, new URL(expectedRuntime).password]),
    ...overrides,
  };
}

function runProbe(configPath, overrides, expectedRuntime) {
  return spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', PROBE, configPath],
    { cwd: WEB_DIR, env: probeEnv(overrides, expectedRuntime), encoding: 'utf8' }
  );
}

function probe(configPath, overrides, expectedRuntime) {
  const run = runProbe(configPath, overrides, expectedRuntime);
  const line = run.stdout.split('\n').find(entry => entry.startsWith('REPORT_PROBE '));
  assert.ok(line, `probe produced no result (exit ${run.status})`);
  return JSON.parse(line.slice('REPORT_PROBE '.length));
}

test('serialized Playwright config carries no lane credentials', () => {
  const result = probe(path.join(WEB_DIR, 'playwright.config.ts'));
  assert.ok(result.envKeys.includes('NODE_ENV'), 'webServer env must be evaluated');
  assert.deepEqual(result.leaked, []);
  const shell = spawnSync(
    'sh',
    ['-c', `${result.command.split('bash ')[0]}printenv DATABASE_URL_RLS`],
    {
      // Synthetic environment only, so a failure can never echo an inherited credential.
      env: { PATH: process.env.PATH, E2E_SERVER_DATABASE_URL_RLS: RUNTIME_URL },
      encoding: 'utf8',
    }
  );
  assert.ok(shell.stdout.trim() === RUNTIME_URL, 'server prefix must still pass the runtime role');
});

test('a new managed run derives the same restricted target for its worker and server', () => {
  const expectedRuntime = resolveE2eRuntimeUrl(CANARIES.E2E_DATABASE_URL);
  const result = probe(
    path.join(WEB_DIR, 'playwright.config.ts'),
    { E2E_SERVER_DATABASE_URL_RLS: '' },
    expectedRuntime
  );
  assert.equal(result.runtimeMatches, true);
  assert.equal(result.setupRetained, true);
  assert.match(result.command, /^E2E_DATABASE_URL_RLS="\$E2E_SERVER_DATABASE_URL_RLS" /u);
  assert.deepEqual(result.leaked, []);
});

test('the Playwright CLI loads the managed database configuration', () => {
  const cli = path.join(WEB_DIR, 'node_modules/@playwright/test/cli.js');
  const run = spawnSync(process.execPath, [cli, 'test', '--list', '--project=setup-ks'], {
    cwd: WEB_DIR,
    env: probeEnv({ E2E_SERVER_DATABASE_URL_RLS: '' }),
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, 'Playwright must load the config through its normal entry point');
  assert.match(run.stdout, /\[setup-ks\].*save auth storage state/u);
});

test('a Playwright worker can load the runtime role after managed config', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-role-worker-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const config = path.join(dir, 'playwright.config.ts');
  const testApi = path.join(WEB_DIR, 'node_modules/@playwright/test/index.js');
  const databaseConfig = path.join(WEB_DIR, 'playwright-database-env.ts');
  const roleModule = new URL('../e2e-runtime-role.mjs', import.meta.url).href;
  fs.writeFileSync(
    config,
    `import { configureE2eDatabaseEnv } from ${JSON.stringify(databaseConfig)};
configureE2eDatabaseEnv();
export default { testDir: '.', workers: 1 };`
  );
  fs.writeFileSync(
    path.join(dir, 'runtime-role.spec.ts'),
    `import { expect, test } from ${JSON.stringify(testApi)};
const roleModule: string = ${JSON.stringify(roleModule)};
test('loads the guarded runtime API', async () => {
  const { openGuardedClient, resolveE2eRuntimeUrl } = await import(roleModule);
  expect(typeof openGuardedClient).toBe('function');
  expect(resolveE2eRuntimeUrl(process.env.E2E_DATABASE_URL))
    .toBe(process.env.E2E_SERVER_DATABASE_URL_RLS);
});`
  );

  const cli = path.join(WEB_DIR, 'node_modules/@playwright/test/cli.js');
  const run = spawnSync(process.execPath, [cli, 'test', '--config', config, '--reporter=line'], {
    cwd: WEB_DIR,
    env: probeEnv({ E2E_SERVER_DATABASE_URL_RLS: '' }),
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(run.status, 0, run.error?.message ?? run.stdout);
});

test('external, reused and discovery-only runs do not derive a server target', () => {
  const config = path.join(WEB_DIR, 'playwright.config.ts');
  for (const overrides of [
    { PW_EXTERNAL_SERVER: '1' },
    { PW_REUSE_SERVER: '1' },
    { E2E_DATABASE_URL: '' },
  ]) {
    const result = probe(config, { E2E_SERVER_DATABASE_URL_RLS: '', ...overrides });
    assert.equal(result.hasRuntime, false);
  }
});

test('a managed run refuses foreign, mismatched or privileged database targets', () => {
  const config = path.join(WEB_DIR, 'playwright.config.ts');
  for (const [overrides, expectedError] of [
    [
      { E2E_DATABASE_URL: CANARIES.E2E_DATABASE_URL.replace('127.0.0.1', 'db.example.test') },
      /disposable local database/u,
    ],
    [
      { E2E_DATABASE_URL_RLS: CANARIES.E2E_DATABASE_URL_RLS.replace(':5432/', ':5433/') },
      /same disposable database/u,
    ],
    [
      { E2E_DATABASE_URL: CANARIES.E2E_DATABASE_URL.replace('/interdomestik_test', '/unknown_db') },
      /disposable local database/u,
    ],
    [
      { E2E_SERVER_DATABASE_URL_RLS: CANARIES.E2E_DATABASE_URL },
      /must connect as interdomestik_e2e_runtime/u,
    ],
    [
      { E2E_SERVER_DATABASE_URL_RLS: RUNTIME_URL.replace(':5432/', ':5433/') },
      /must target the admin URL database/u,
    ],
    [{ PGSERVICE: 'foreign' }, /disposable local database/u],
  ]) {
    const run = runProbe(config, { E2E_SERVER_DATABASE_URL_RLS: '', ...overrides });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, expectedError);
  }
});

test('probe detects spread, wrapped and direct credential forms', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-env-probe-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const forms = [
    '...process.env',
    '...(process.env)',
    '...{ ...process.env }',
    'DATABASE_URL: process.env.DATABASE_URL',
    'BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET',
  ];
  forms.forEach((form, index) => {
    const file = path.join(dir, `unsafe-${index}.mjs`);
    fs.writeFileSync(
      file,
      `export default { webServer: { command: 'bash x', env: { NODE_ENV: 'production', ${form} } } };\n`
    );
    assert.notDeepEqual(probe(file).leaked, [], form);
  });
});

const WP18_CONFIG = path.join(WEB_DIR, 'playwright.wp18.config.ts');
const WP18_SERVER = path.join(WEB_DIR, 'e2e/gate/wp18-managed-server.mjs');
// The managed run's allowlisted environment: the runtime login in every slot, no setup credential.
const MANAGED = {
  WP18_MANAGED_RUNTIME_ONLY: '1',
  DATABASE_URL: RUNTIME_URL,
  DATABASE_URL_RLS: RUNTIME_URL,
  E2E_DATABASE_URL: '',
  E2E_DATABASE_URL_RLS: '',
  DB_RLS_ROLE: '',
  MEMBER_IMPORT_HMAC_KEY_V1: 'canary-import-key',
  WP18_MANAGED_RUN_ID: 'canary-run',
  WP18_MANAGED_SOCKET: '/canary-socket',
};

test('the managed WP-18 config serializes no credential, key or socket', () => {
  const secrets = [...SECRET_PARTS, 'canary-import-key', 'canary-run', 'canary-socket'];
  const result = probe(WP18_CONFIG, { ...MANAGED, REPORT_PROBE_SECRETS: JSON.stringify(secrets) });
  assert.equal(result.command, 'node e2e/gate/wp18-managed-server.mjs');
  assert.deepEqual(result.envKeys.toSorted(), ['HOSTNAME', 'NODE_ENV', 'PORT']);
  assert.deepEqual(result.leaked, []);
});

test('the managed WP-18 config refuses every other database posture', () => {
  for (const [overrides, expectedError] of [
    [{ WP18_MANAGED_RUNTIME_ONLY: '' }, /requires WP18_MANAGED_RUNTIME_ONLY=1/u],
    [{ PW_REUSE_SERVER: '1' }, /starts its own server/u],
    [{ PW_EXTERNAL_SERVER: '1' }, /starts its own server/u],
    [{ E2E_DATABASE_URL: CANARIES.E2E_DATABASE_URL }, /must not receive E2E_DATABASE_URL/u],
    [{ PGPASSWORD: 'canary-driver' }, /must not receive PGPASSWORD/u],
    [{ DB_RLS_ROLE: 'interdomestik_runtime_rls' }, /must not receive DB_RLS_ROLE/u],
    [{ E2E_SERVER_DATABASE_URL_RLS: '' }, /requires E2E_SERVER_DATABASE_URL_RLS/u],
    [{ E2E_SERVER_DATABASE_URL_RLS: CANARIES.DATABASE_URL }, /requires the restricted login/u],
    [
      { E2E_SERVER_DATABASE_URL_RLS: RUNTIME_URL.replace('127.0.0.1', 'db.example.test') },
      /requires the restricted login on a loopback database/u,
    ],
    [{ DATABASE_URL: CANARIES.DATABASE_URL }, /refuses another credential in DATABASE_URL/u],
  ]) {
    const run = runProbe(WP18_CONFIG, { ...MANAGED, ...overrides });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, expectedError);
    assert.ok(!SECRET_PARTS.some(secret => run.stderr.includes(secret)));
  }
});

test('the managed WP-18 launcher stops before Next on any other credential', () => {
  for (const [overrides, expectedError] of [
    [{ E2E_SERVER_DATABASE_URL_RLS: '' }, /E2E_SERVER_DATABASE_URL_RLS is missing/u],
    [{ E2E_SERVER_DATABASE_URL_RLS: CANARIES.DATABASE_URL }, /not the restricted runtime login/u],
    [{ DATABASE_URL: CANARIES.DATABASE_URL }, /DATABASE_URL is not the restricted/u],
    [{ E2E_DATABASE_URL: CANARIES.E2E_DATABASE_URL }, /harness-only settings/u],
    [{ WP18_SETUP_CANARY: 'canary-setup' }, /harness-only settings/u],
    [{ WP18_MANAGED_SOCKET: '' }, /missing WP18_MANAGED_SOCKET/u],
  ]) {
    const run = spawnSync(process.execPath, [WP18_SERVER], {
      cwd: WEB_DIR,
      env: { PATH: process.env.PATH, ...CANARIES, ...MANAGED, ...overrides },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.equal(run.status, 1);
    assert.match(run.stderr, expectedError);
    assert.ok(!/canary-/u.test(run.stderr + run.stdout), 'a refusal must name settings only');
  }
});

test('the managed WP-18 child receives an explicit environment only', async () => {
  const { managedEnvironment } = await import(WP18_SERVER);
  const { E2E_SERVER_DATABASE_URL_RLS } = CANARIES;
  const child = managedEnvironment({
    ...MANAGED,
    E2E_SERVER_DATABASE_URL_RLS,
    BETTER_AUTH_SECRET: CANARIES.BETTER_AUTH_SECRET,
    ZZ_UNLISTED_INHERITED: 'canary-unlisted',
    WP18_OBSERVER_SOCKET: '/canary-observer',
    WP18_MANAGED_PID_FILE: '/canary-pid',
    GH_LOOKUP_TOKEN: 'canary-gh-token',
  });
  assert.equal(child.DATABASE_URL, RUNTIME_URL);
  assert.equal(child.DATABASE_URL_RLS, RUNTIME_URL);
  assert.equal(child.REQUIRE_RLS_INTEGRATION, '1');
  assert.ok(!('DB_RLS_ROLE' in child));
  assert.doesNotMatch(JSON.stringify(child), /unlisted|observer|canary-pid|gh-token/u);
});

test('the shared gate config registers no managed WP-18 case', () => {
  const cli = path.join(WEB_DIR, 'node_modules/@playwright/test/cli.js');
  const spec = 'e2e/gate/staff-member-import.spec.ts';
  const run = spawnSync(
    process.execPath,
    [
      cli,
      'test',
      '--list',
      '--project=gate-ks-sq',
      spec,
      'e2e/gate/admin-member-import-preview.spec.ts',
    ],
    { cwd: WEB_DIR, env: probeEnv({ E2E_SERVER_DATABASE_URL_RLS: '' }), encoding: 'utf8' }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /admin-member-import-preview/u);
  assert.doesNotMatch(run.stdout, /staff-member-import/u);
});
