// The credential contract of the managed WP-18 run: config and launcher accept exactly this run's
// identity login and the restricted runtime login, and serialize or print neither.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  LaunchRefusal,
  currentHead,
  forwardManagedOutput,
  managedEnvironment,
  spawnManagedServer,
  standaloneServer,
  testedHead,
} from '../../apps/web/e2e/gate/wp18-managed-server.mjs';

const WEB_DIR = fileURLToPath(new URL('../../apps/web/', import.meta.url));
const SERVER = path.join(WEB_DIR, 'e2e/gate/wp18-managed-server.mjs');
const LOGIN = 'interdomestik_wp18_identity_0123456789ab';
const url = (login, { port = 5432, database = 'wp18_managed_0123456789ab' } = {}) =>
  `postgresql://${login}:canary-${login.slice(-8)}-pass@127.0.0.1:${port}/${database}`;
const IDENTITY = url(LOGIN);
const RUNTIME = url('interdomestik_e2e_runtime');
const SETUP = url('setup-owner');
const MANAGED = {
  WP18_MANAGED_RUNTIME_ONLY: '1',
  PW_EXTERNAL_SERVER: '0',
  PW_REUSE_SERVER: '0',
  WP18_IDENTITY_LOGIN: LOGIN,
  DATABASE_URL: IDENTITY,
  DATABASE_URL_RLS: RUNTIME,
  E2E_SERVER_DATABASE_URL_RLS: RUNTIME,
  BETTER_AUTH_SECRET: 'canary-auth-secret',
  MEMBER_IMPORT_HMAC_KEY_V1: 'canary-import-key',
  WP18_MANAGED_RUN_ID: 'canary-run',
};
const environment = overrides => ({ PATH: process.env.PATH, ...MANAGED, ...overrides });
const LOAD = `const loaded = await import(process.argv[1]);
const config = loaded.default?.default ?? loaded.default;
console.log('CONFIG ' + JSON.stringify(config.webServer) + JSON.stringify(config));`;
const loadConfig = overrides =>
  spawnSync(
    process.execPath,
    ['--import', 'tsx', '--input-type=module', '-e', LOAD, './playwright.wp18.config.ts'],
    { cwd: WEB_DIR, env: environment(overrides), encoding: 'utf8' }
  );
const launch = overrides =>
  spawnSync(process.execPath, [SERVER], {
    cwd: WEB_DIR,
    env: environment(overrides),
    encoding: 'utf8',
    timeout: 30_000,
  });

// Each case: what is wrong, the changed settings, and how the config and the launcher refuse it.
const REFUSED = [
  ['swapped logins', { DATABASE_URL: RUNTIME, DATABASE_URL_RLS: IDENTITY }],
  [
    'consistently swapped logins',
    { DATABASE_URL: RUNTIME, DATABASE_URL_RLS: IDENTITY, E2E_SERVER_DATABASE_URL_RLS: IDENTITY },
  ],
  ['the runtime login in both slots', { DATABASE_URL: RUNTIME }],
  ['a missing identity login', { DATABASE_URL: '' }],
  ['a missing runtime login', { DATABASE_URL_RLS: '', E2E_SERVER_DATABASE_URL_RLS: '' }],
  ['the setup login for identity', { DATABASE_URL: SETUP }],
  [
    'the setup login named as identity',
    { DATABASE_URL: SETUP, WP18_IDENTITY_LOGIN: 'setup-owner' },
  ],
  [
    'the setup login for the runtime',
    { DATABASE_URL_RLS: SETUP, E2E_SERVER_DATABASE_URL_RLS: SETUP },
  ],
  ['the identity login of another run', { DATABASE_URL: url(LOGIN.replace('0123', '9999')) }],
  ['another database', { DATABASE_URL: url(LOGIN, { database: 'postgres' }) }],
  ['another server', { DATABASE_URL: url(LOGIN, { port: 5433 }) }],
  ['a remote server', { DATABASE_URL: IDENTITY.replace('127.0.0.1', 'db.example.test') }],
  ['a retained harness URL', { E2E_DATABASE_URL: SETUP }],
  ['a role switch', { DB_RLS_ROLE: 'interdomestik_runtime_rls' }],
  ['a driver password', { PGPASSWORD: 'canary-driver' }],
];

test('the config and the launcher refuse every other credential posture, naming settings only', () => {
  for (const [name, overrides] of REFUSED) {
    const config = loadConfig(overrides);
    assert.notEqual(config.status, 0, `config accepted ${name}`);
    assert.match(
      config.stderr,
      /The managed WP-18 run (?:must not receive|requires|refuses)/u,
      name
    );
    // The credential check itself must refuse. A missing build would also stop the launcher.
    assert.throws(() => managedEnvironment(environment(overrides)), LaunchRefusal, name);
    const server = launch(overrides);
    assert.equal(server.status, 1, `launcher accepted ${name}`);
    assert.match(server.stderr, /^\[wp18-managed-server\] refused: (?!launch failed)/u, name);
    assert.doesNotMatch(server.stderr + server.stdout, /canary-/u, name);
  }
});

test('the config needs its explicit flag and starts its own server', () => {
  for (const overrides of [
    { WP18_MANAGED_RUNTIME_ONLY: '' },
    { PW_REUSE_SERVER: '1' },
    { PW_EXTERNAL_SERVER: '1' },
  ])
    assert.notEqual(loadConfig(overrides).status, 0);
});

test('the serialized config carries no credential, key or run identifier', () => {
  const run = loadConfig({});
  assert.equal(run.status, 0, 'the approved posture must load');
  assert.match(run.stdout, /^CONFIG \{"command":"node e2e\/gate\/wp18-managed-server\.mjs"/u);
  assert.doesNotMatch(run.stdout, /canary-|interdomestik_(?:wp18_identity|e2e_runtime)/u);
});

test('the app gets exactly the two logins and an explicit environment', () => {
  const child = managedEnvironment({
    ...MANAGED,
    WP18_OBSERVER_SOCKET: '/canary-observer',
    WP18_MANAGED_PID_FILE: '/canary-pid',
    WP18_STATE_DIR: '/canary-state',
    GH_LOOKUP_TOKEN: 'canary-gh-token',
  });
  assert.equal(child.DATABASE_URL, IDENTITY);
  assert.equal(child.DATABASE_URL_RLS, RUNTIME);
  assert.equal(child.REQUIRE_RLS_INTEGRATION, '1');
  assert.doesNotMatch(
    JSON.stringify(child),
    /setup-owner|observer|canary-pid|canary-state|gh-token/u
  );
  assert.throws(
    () => managedEnvironment({ ...MANAGED, WP18_SETUP_CANARY: 'canary-setup' }),
    /harness-only settings/u
  );
});

test('the app log redacts split query parameters, cookies, credentials and secret settings', async () => {
  const input = new PassThrough();
  const output = new PassThrough();
  let logged = '';
  output.setEncoding('utf8').on('data', chunk => (logged += chunk));
  const closed = once(input, 'end');
  forwardManagedOutput(input, output);

  const log = [
    '✓ Ready in 123ms',
    'Error: Failed query: select * from session where token = $1',
    'params: canary-session-token',
    'Set-Cookie: better-auth.session_token=canary-cookie; HttpOnly',
    `cookie: second=canary-other-cookie; first=canary-cookie`,
    `connection failed: ${IDENTITY}`,
    ...Object.keys(MANAGED)
      .filter(name => name === 'BETTER_AUTH_SECRET' || name === 'MEMBER_IMPORT_HMAC_KEY_V1')
      .map(name => `${name}=${MANAGED[name]}`),
    MANAGED.WP18_MANAGED_RUN_ID,
    'failed with database password canary-23456789-pass',
  ].join('\r\n');
  // Separate every byte, including inside the UTF-8 startup marker and between CR and LF.
  for (const byte of Buffer.from(log)) input.write(Buffer.of(byte));
  input.end();
  await closed;
  assert.match(logged, /Ready/u);
  assert.match(logged, /Database query failed/u);
  assert.match(logged, /redacted/u);
  assert.doesNotMatch(logged, /canary-|interdomestik_wp18_identity_/u);
});

test('the spawned app sends both streams through the redactor and reports its exit code', async t => {
  const web = mkdtempSync(path.join(tmpdir(), 'wp18-output-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const server = path.join(web, 'server.cjs');
  writeFileSync(
    server,
    `process.stdout.write('✓ Ready in 10ms\\n' + process.env.BETTER_AUTH_SECRET);
     process.stderr.write('Failed query: select from session\\nparams: canary-token');
     process.exitCode = 7;`
  );
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  let out = '';
  let err = '';
  stdout.setEncoding('utf8').on('data', chunk => (out += chunk));
  stderr.setEncoding('utf8').on('data', chunk => (err += chunk));

  const child = spawnManagedServer(server, managedEnvironment(environment({})), { stdout, stderr });
  assert.deepEqual(await once(child, 'close'), [7, null]);
  assert.match(out, /Ready/u);
  assert.match(err, /Database query failed/u);
  assert.doesNotMatch(out + err, /canary-/u);
});

test('the launcher serves only a build of the commit the harness fixed', t => {
  const [tested, moved] = ['a'.repeat(40), 'b'.repeat(40)];
  assert.equal(testedHead({ WP18_TESTED_HEAD: tested }, tested), tested);
  for (const env of [{}, { WP18_TESTED_HEAD: 'HEAD' }, { WP18_TESTED_HEAD: tested }])
    assert.throws(() => testedHead(env, moved), LaunchRefusal);

  const web = mkdtempSync(path.join(tmpdir(), 'wp18-build-'));
  t.after(() => rmSync(web, { recursive: true, force: true }));
  const app = path.join(web, '.next/standalone/apps/web');
  mkdirSync(path.join(app, '.next/static'), { recursive: true });
  writeFileSync(path.join(app, 'server.js'), '');
  const stamp = JSON.stringify({ gitSha: tested });
  writeFileSync(path.join(web, '.next/standalone/.build-stamp.json'), stamp);
  assert.equal(standaloneServer(tested, web), path.join(app, 'server.js'));
  assert.throws(() => standaloneServer(moved, web), /not from this head/u);
});

test('the launcher writes the run PID only at the harness path and refuses a failed write', t => {
  const scratch = realpathSync(mkdtempSync(path.join(tmpdir(), 'wp18-launch-')));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const launcher = path.join(scratch, 'apps/web/e2e/gate/wp18-managed-server.mjs');
  const standalone = path.join(scratch, 'apps/web/.next/standalone');
  const app = path.join(standalone, 'apps/web');
  mkdirSync(path.dirname(launcher), { recursive: true });
  mkdirSync(path.join(app, '.next/static'), { recursive: true });
  copyFileSync(SERVER, launcher);
  const head = currentHead();
  const gitDir = execFileSync('/usr/bin/git', ['rev-parse', '--absolute-git-dir'], {
    cwd: WEB_DIR,
    encoding: 'utf8',
  }).trim();
  writeFileSync(path.join(standalone, '.build-stamp.json'), JSON.stringify({ gitSha: head }));
  writeFileSync(path.join(app, 'server.js'), `setTimeout(() => console.log('✓ Ready in 1ms'), 50)`);

  const run = mkdtempSync(path.join(scratch, 'wp18-'));
  const pidFile = path.join(run, 'pid');
  const other = mkdtempSync(path.join(scratch, 'wp18-'));
  const outside = path.join(other, 'pid');
  const start = (file, directory = run) =>
    spawnSync(process.execPath, [launcher], {
      env: environment({
        GIT_DIR: gitDir,
        HOME: process.env.HOME,
        TMPDIR: scratch,
        WP18_TESTED_HEAD: head,
        WP18_STATE_DIR: directory,
        WP18_MANAGED_PID_FILE: file,
      }),
      encoding: 'utf8',
      timeout: 30_000,
    });
  const refused = (file, reason, directory) => {
    const result = start(file, directory);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, reason);
    assert.equal(result.stdout, '');
  };

  const pathRefusal = /refused: WP18_MANAGED_PID_FILE/u;
  refused(outside, pathRefusal);
  refused(`${run}/../${path.basename(other)}/pid`, pathRefusal);
  assert.equal(existsSync(outside), false);
  const linkedRun = path.join(scratch, 'wp18-linked');
  symlinkSync(other, linkedRun, 'dir');
  refused(path.join(linkedRun, 'pid'), pathRefusal, linkedRun);
  assert.equal(existsSync(outside), false);

  symlinkSync(outside, pidFile);
  refused(pidFile, /refused:/u);
  assert.equal(existsSync(outside), false);
  rmSync(pidFile);
  mkdirSync(pidFile);
  refused(pidFile, /refused: launch failed/u);
  rmSync(pidFile, { recursive: true });

  const result = start(pidFile);
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(pidFile, 'utf8'), /^[1-9]\d*$/u);
  assert.match(result.stdout, /\[wp18 app\] Ready/u);
});

test('the shared gate config registers no managed case', () => {
  const cli = path.join(WEB_DIR, 'node_modules/@playwright/test/cli.js');
  const managed = ['staff-member-import', 'admin-member-import-review'];
  const specs = [...managed, 'admin-member-import-preview'];
  const run = spawnSync(
    process.execPath,
    [
      cli,
      'test',
      '--list',
      '--project=gate-ks-sq',
      ...specs.map(name => `e2e/gate/${name}.spec.ts`),
    ],
    {
      cwd: WEB_DIR,
      env: { PATH: process.env.PATH, HOME: process.env.HOME, PW_EXTERNAL_SERVER: '1' },
      encoding: 'utf8',
    }
  );
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /admin-member-import-preview/u);
  for (const name of managed) assert.ok(!run.stdout.includes(name), name);
});
