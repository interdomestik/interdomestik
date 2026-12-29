#!/usr/bin/env node
// Starts the exact-head standalone app for the managed WP-18 run with an explicit environment: the
// run's read-only identity login as DATABASE_URL and the restricted runtime login as
// DATABASE_URL_RLS. It never provisions a role, loads a .env file or accepts another credential.
import { execFileSync, spawn } from 'node:child_process';
import {
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const WEB = fileURLToPath(new URL('../../', import.meta.url));
const ROOT = path.resolve(WEB, '../..');
const RUNTIME_LOGIN = 'interdomestik_e2e_runtime';
const IDENTITY_LOGIN = /^interdomestik_wp18_identity_[0-9a-f]{12}$/u;
const PASSED = [
  'PATH',
  'HOME',
  'TMPDIR',
  'LANG',
  'BETTER_AUTH_SECRET',
  'MEMBER_IMPORT_HMAC_KEY_V1',
  'WP18_MANAGED_RUN_ID',
];

export class LaunchRefusal extends Error {}
function refuse(reason) {
  throw new LaunchRefusal(reason);
}

function loopbackUrl(value, name) {
  let url;
  try {
    url = new URL(value ?? '');
  } catch {
    refuse(`${name} is missing or invalid`);
  }
  const loopback = ['127.0.0.1', 'localhost'].includes(url.hostname);
  if (!/^postgres(?:ql)?:$/u.test(url.protocol) || !loopback || url.search)
    refuse(`${name} is not a loopback database`);
  return url;
}

/** The two logins of this run, each in its own slot, on one database. */
function credentials(env) {
  const identity = loopbackUrl(env.DATABASE_URL, 'DATABASE_URL');
  const runtime = loopbackUrl(env.DATABASE_URL_RLS, 'DATABASE_URL_RLS');
  if (decodeURIComponent(runtime.username) !== RUNTIME_LOGIN)
    refuse('DATABASE_URL_RLS is not the restricted runtime login');
  if (env.DATABASE_URL_RLS !== env.E2E_SERVER_DATABASE_URL_RLS)
    refuse('DATABASE_URL_RLS names another credential');
  const login = env.WP18_IDENTITY_LOGIN ?? '';
  if (!IDENTITY_LOGIN.test(login) || decodeURIComponent(identity.username) !== login)
    refuse('DATABASE_URL is not the identity login of this run');
  if (identity.host !== runtime.host || identity.pathname !== runtime.pathname)
    refuse('the two logins name different databases');
  return { DATABASE_URL: env.DATABASE_URL, DATABASE_URL_RLS: env.DATABASE_URL_RLS };
}

/** The complete environment of the standalone child. Nothing else is inherited. */
export function managedEnvironment(env) {
  const retained = Object.keys(env).filter(
    name =>
      /^(?:E2E_DATABASE_URL|E2E_OBSERVER_|WP18_SETUP_|PG[A-Z]+$|DB_RLS_ROLE$)/u.test(name) &&
      env[name]
  );
  if (retained.length > 0)
    refuse(`harness-only settings reached the launcher: ${retained.join(', ')}`);
  if (env.WP18_MANAGED_RUNTIME_ONLY !== '1') refuse('WP18_MANAGED_RUNTIME_ONLY=1 is required');
  const urls = credentials(env);
  const missing = PASSED.slice(4).filter(name => !env[name]);
  if (missing.length > 0) refuse(`missing ${missing.join(', ')}`);
  const port = env.PORT ?? '3000';
  const base = `http://127.0.0.1:${port}`;
  const origins = ['127.0.0.1', 'ks.127.0.0.1.nip.io', 'mk.127.0.0.1.nip.io'].map(
    host => `http://${host}:${port}`
  );
  return {
    ...Object.fromEntries(PASSED.flatMap(name => (env[name] ? [[name, env[name]]] : []))),
    NODE_ENV: 'production',
    NODE_OPTIONS: '--dns-result-order=ipv4first',
    HOSTNAME: '127.0.0.1',
    PORT: port,
    NEXT_PUBLIC_APP_URL: base,
    BETTER_AUTH_URL: base,
    BETTER_AUTH_TRUSTED_ORIGINS: origins.join(','),
    INTERDOMESTIK_AUTOMATED: '1',
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
    ...urls,
    REQUIRE_RLS_INTEGRATION: '1',
    DEFAULT_PUBLIC_TENANT_ID: 'tenant_ks',
    SENTRY_DSN: '',
    NEXT_PUBLIC_SENTRY_DSN: '',
    UPSTASH_REDIS_REST_URL: '',
    UPSTASH_REDIS_REST_TOKEN: '',
  };
}

/** The commit the harness fixed for this run. The checkout must still be at it. */
export function testedHead(env, current = currentHead()) {
  const head = env.WP18_TESTED_HEAD ?? '';
  if (!/^[0-9a-f]{40}$/u.test(head)) refuse('WP18_TESTED_HEAD is missing or invalid');
  if (head !== current) refuse('the checkout is not at the tested commit');
  return head;
}

/** The standalone server built from the tested commit, without copied secret files. */
export function standaloneServer(head, web = WEB) {
  const standalone = path.join(web, '.next/standalone');
  const app = path.join(standalone, 'apps/web');
  const server = path.join(app, 'server.js');
  const stamp = path.join(standalone, '.build-stamp.json');
  if (!existsSync(server) || !existsSync(stamp)) refuse('no standalone build of this head');
  if (JSON.parse(readFileSync(stamp, 'utf8')).gitSha !== head)
    refuse('the standalone build is not from this head');
  const copied = [standalone, app].flatMap(directory =>
    readdirSync(directory).filter(name => name.startsWith('.env'))
  );
  if (copied.length > 0) refuse('the standalone build carries environment files');
  const assets = path.join(app, '.next/static');
  if (!existsSync(assets)) {
    mkdirSync(path.dirname(assets), { recursive: true });
    symlinkSync(path.join(web, '.next/static'), assets);
  }
  return server;
}

export function currentHead() {
  return execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
}

/** Emit fixed diagnostics only. Driver errors can carry bare parameters and nested causes. */
export function forwardManagedOutput(input, output) {
  const lines = createInterface({ input, crlfDelay: Infinity, terminal: false });
  lines.on('line', line => {
    let message = '[redacted app output]';
    if (/^\s*✓\s*Starting\.\.\./u.test(line)) message = 'Starting';
    else if (/^\s*✓\s*Ready in\b/u.test(line)) message = 'Ready';
    else if (line.includes('Failed query:')) message = 'Database query failed';
    output.write(`[wp18 app] ${message}\n`);
  });
}

export function spawnManagedServer(server, env, { stdout, stderr } = process) {
  const child = spawn(process.execPath, [server], {
    cwd: path.dirname(server),
    env,
    stdio: ['inherit', 'pipe', 'pipe'],
  });
  forwardManagedOutput(child.stdout, stdout);
  forwardManagedOutput(child.stderr, stderr);
  return child;
}

function managedPidPath(file, stateDir) {
  const temporary = path.resolve(tmpdir());
  const directory = path.basename(stateDir ?? '');
  const expectedDirectory = path.join(temporary, directory);
  const invalid = 'WP18_MANAGED_PID_FILE must be the run directory’s pid file';
  // The harness passes mkdtemp(tmpdir()/wp18-) and joins the fixed name "pid".
  if (
    !/^wp18-[a-z\d]{6}$/iu.test(directory) ||
    stateDir !== expectedDirectory ||
    file !== path.join(expectedDirectory, 'pid')
  ) {
    refuse(invalid);
  }
  const resolvedDirectory = path.join(realpathSync(temporary), directory);
  const entry = lstatSync(resolvedDirectory);
  if (!entry.isDirectory() || entry.uid !== process.getuid() || (entry.mode & 0o077) !== 0) {
    refuse(invalid);
  }
  return path.join(resolvedDirectory, 'pid');
}

function launch() {
  const env = managedEnvironment(process.env);
  const server = standaloneServer(testedHead(process.env));
  const child = spawnManagedServer(server, env);
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
    process.on(signal, () => child.kill(signal));
  child.on('error', () => process.exit(1));
  child.on('close', (code, signal) => {
    process.exitCode = signal ? 1 : (code ?? 1);
  });
  // The harness reads the real child environment and arguments from this process identifier.
  try {
    const { WP18_MANAGED_PID_FILE: file, WP18_STATE_DIR: stateDir } = process.env;
    if (file) {
      writeFileSync(managedPidPath(file, stateDir), String(child.pid), {
        mode: 0o600,
        flag: constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
      });
    }
  } catch (error) {
    // An app that outlives its launcher would hold the database the harness has to drop.
    child.kill('SIGKILL');
    throw error;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    launch();
  } catch (error) {
    // Refusals name settings, never values.
    console.error(
      `[wp18-managed-server] refused: ${error instanceof LaunchRefusal ? error.message : 'launch failed'}`
    );
    process.exit(1);
  }
}
