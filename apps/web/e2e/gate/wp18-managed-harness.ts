// WP-18 managed run, S2b. Owns the setup credential: it migrates and seeds one scratch database,
// provisions and attests the restricted login, signs the fixture actors in through Better Auth and
// answers two fixed fixture reads on a private socket. The runner and the built app start with an
// allowlisted environment and never receive the setup credential.
//
//   E2E_DATABASE_URL=<disposable PostgreSQL 17.12> \
//     node --conditions=react-server --import tsx e2e/gate/wp18-managed-harness.ts [--list] \
//     e2e/gate/staff-member-import.spec.ts
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { DisposableClient } from '../../../../packages/database/src/disposable-client';
import {
  migrateJournal,
  withScratchDatabase,
} from '../../../../packages/database/test/pg/scratch-database';
import {
  effects,
  seedPopulation,
  verifyInventory,
} from '../../src/actions/member-import/wp18-action.fixture';
import {
  attestRuntime,
  childProcessText,
  forcedPolicies,
  refusedLaunches,
} from './wp18-harness-attestation';
import { fixtureSession, loadIdentity, serve, writeStates } from './wp18-harness-identity';
import { RUNTIME_LOGIN } from './wp18-runtime-target';

const WEB = path.resolve(__dirname, '../..');
const ROOT = path.resolve(WEB, '../..');
const MIGRATIONS = path.join(ROOT, 'packages/database/drizzle');
const RESULTS = path.join(WEB, 'test-results/wp18');
const LIST_ONLY_URL = `postgresql://${RUNTIME_LOGIN}:list-only-no-connection@127.0.0.1:5432/interdomestik_test`;

type Settings = Readonly<Record<string, string>>;

/** Everything the Playwright runner and launcher may inherit. */
function runnerEnvironment(runtimeUrl: string, settings: Settings): NodeJS.ProcessEnv {
  const inherited = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'PLAYWRIGHT_BROWSERS_PATH'].flatMap(name =>
    process.env[name] ? [[name, process.env[name]]] : []
  );
  return {
    ...Object.fromEntries(inherited),
    NODE_ENV: 'test',
    PW_PORT: process.env.PW_PORT ?? '3000',
    PW_EXTERNAL_SERVER: '0',
    PW_REUSE_SERVER: '0',
    WP18_MANAGED_RUNTIME_ONLY: '1',
    E2E_SERVER_DATABASE_URL_RLS: runtimeUrl,
    DATABASE_URL: runtimeUrl,
    DATABASE_URL_RLS: runtimeUrl,
    REQUIRE_RLS_INTEGRATION: '1',
    ...settings,
  };
}

function playwright(args: readonly string[], env: NodeJS.ProcessEnv) {
  const cli = path.join(WEB, 'node_modules/@playwright/test/cli.js');
  return spawn(
    process.execPath,
    [cli, 'test', '--config=playwright.wp18.config.ts', '--retries=0', ...args],
    { cwd: WEB, env, stdio: 'inherit' }
  );
}
const exitOf = (child: ReturnType<typeof spawn>) =>
  new Promise<number>(resolve => child.once('exit', code => resolve(code ?? 1)));

async function manage(admin: DisposableClient, setupUrl: string, args: readonly string[]) {
  const port = process.env.PW_PORT ?? '3000';
  const origin = `http://127.0.0.1:${port}`;
  await migrateJournal(admin, MIGRATIONS);
  const { provisionE2eRuntimeRole } = await import('../../../../scripts/e2e-runtime-role.mjs');
  const runtimeUrl: string = await provisionE2eRuntimeRole({
    adminUrl: setupUrl,
    runtimeUrl: undefined,
  });
  const login = await attestRuntime(runtimeUrl);
  const policies = await forcedPolicies(admin);
  const ks = await seedPopulation(admin, 'tenant_ks', 3);
  const mk = await seedPopulation(admin, 'tenant_mk', 3);
  const populations = [ks, mk];
  for (const population of populations) await verifyInventory(admin, population);

  const canary = `wp18-setup-canary-${randomBytes(16).toString('hex')}`;
  const secret = randomBytes(32).toString('base64url');
  Object.assign(process.env, {
    WP18_SETUP_CANARY: canary,
    DATABASE_URL: setupUrl,
    DATABASE_URL_RLS: setupUrl,
    BETTER_AUTH_SECRET: secret,
    BETTER_AUTH_URL: origin,
    NEXT_PUBLIC_APP_URL: origin,
    INTERDOMESTIK_AUTOMATED: '1',
    INTERDOMESTIK_LOCAL_E2E: '1',
    PLAYWRIGHT: '1',
  });
  const identity = await loadIdentity();
  const run = randomUUID();
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-'));
  chmodSync(directory, 0o700);
  const sockets = { fixture: path.join(directory, 'f'), observer: path.join(directory, 'o') };
  const pidFile = path.join(directory, 'pid');
  const servers: Server[] = [];
  let connected = true;
  try {
    await writeStates(identity, directory, origin, ks, 'ks');
    await writeStates(identity, directory, origin, mk, 'mk');
    const env = runnerEnvironment(runtimeUrl, {
      BETTER_AUTH_SECRET: secret,
      MEMBER_IMPORT_HMAC_KEY_V1: randomBytes(32).toString('hex'),
      WP18_MANAGED_RUN_ID: run,
      WP18_MANAGED_SOCKET: sockets.fixture,
      WP18_OBSERVER_SOCKET: sockets.observer,
      WP18_STATE_DIR: directory,
    });
    // The harness answers exactly the hosts that the launcher makes the app trust.
    const { managedEnvironment } = await import('./wp18-managed-server.mjs');
    const hosts = new Set(
      managedEnvironment(env)
        .BETTER_AUTH_TRUSTED_ORIGINS.split(',')
        .map(trusted => new URL(trusted).host)
    );
    servers.push(
      await serve(sockets.fixture, async ({ operation, run: asked, host, cookie, ...rest }) => {
        const admitted =
          connected &&
          asked === run &&
          typeof host === 'string' &&
          hosts.has(host) &&
          typeof cookie === 'string' &&
          Object.keys(rest).length === 0;
        if (!admitted || (operation !== 'session' && operation !== 'tenant')) return null;
        const session = await fixtureSession(identity, populations, host, cookie);
        if (operation === 'session') return { operation, run, session };
        const tenant = session ? await identity.readActiveTenantId(session.user.tenantId) : null;
        return { operation, run, tenant };
      }),
      // For the test runner only: committed counts and the state of the fixture transport.
      await serve(sockets.observer, async ({ operation, run: asked }) => {
        if (asked !== run) return null;
        if (operation === 'effects') return effects(admin);
        if (operation !== 'connect' && operation !== 'disconnect') return null;
        connected = operation === 'connect';
        return { connected };
      })
    );
    refusedLaunches(env, setupUrl, pidFile);

    const before = await effects(admin);
    const runner = playwright(args, { ...env, WP18_MANAGED_PID_FILE: pidFile });
    const finished = exitOf(runner);
    let childText = '';
    const watch = setInterval(() => {
      if (childText || !existsSync(pidFile)) return;
      childText = childProcessText(readFileSync(pidFile, 'utf8').trim());
    }, 200);
    const code = await finished;
    clearInterval(watch);

    const setupPassword = decodeURIComponent(new URL(setupUrl).password);
    const report = readFileSync(path.join(RESULTS, 'report.json'), 'utf8');
    // The run identifier is the positive control: it proves the real child was read.
    assert.ok(childText.includes(run), 'the standalone child environment was not observed');
    for (const [name, text] of [
      ['child process', childText],
      ['Playwright report', report],
    ] as const) {
      assert.ok(!text.includes(canary), `setup canary reached the ${name}`);
      assert.ok(!text.includes(setupUrl), `setup URL reached the ${name}`);
      assert.ok(!text.includes('E2E_DATABASE_URL='), `setup setting reached the ${name}`);
    }
    assert.ok(!report.includes(new URL(runtimeUrl).password), 'runtime password in the report');
    assert.ok(!report.includes(secret), 'auth secret in the report');
    const { stats } = JSON.parse(report);
    const after = await effects(admin);
    const [{ version }] = await admin`select current_setting('server_version') as version`;
    const [{ harness }] = await admin`select session_user::text as harness`;
    const evidence = {
      head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
      postgres: version,
      adapters: { login: harness, database: 'harness only' },
      app: login,
      policies,
      setupPasswordChecked: setupPassword.length > 0,
      stats,
      before,
      after,
      exitCode: code,
    };
    writeFileSync(path.join(RESULTS, 'evidence.json'), JSON.stringify(evidence, null, 2) + '\n');
    assert.equal(code, 0, 'the managed Playwright run failed');
    assert.equal(stats.skipped, 0, 'the managed run skipped cases');
    assert.ok(stats.expected > 0, 'the managed run had no cases');
  } finally {
    await Promise.all(servers.map(server => new Promise(resolve => server.close(resolve))));
    rmSync(directory, { recursive: true, force: true });
    const pools = globalThis as typeof globalThis & {
      queryClientAdmin?: DisposableClient;
      queryClientRls?: DisposableClient;
    };
    await Promise.all(
      [...new Set([pools.queryClientAdmin, pools.queryClientRls])].map(pool =>
        pool?.end({ timeout: 5 })
      )
    );
  }
}

async function main() {
  const args = process.argv.slice(2);
  mkdirSync(RESULTS, { recursive: true });
  if (args.includes('--list')) {
    // Discovery needs the same environment shape and opens no connection.
    const env = runnerEnvironment(LIST_ONLY_URL, {
      WP18_MANAGED_RUN_ID: randomUUID(),
      WP18_STATE_DIR: '/nonexistent',
      WP18_OBSERVER_SOCKET: '/nonexistent',
    });
    process.exitCode = await exitOf(playwright(args, env));
    return;
  }
  const adminUrl = process.env.E2E_DATABASE_URL;
  if (!adminUrl) throw new Error('E2E_DATABASE_URL is required');
  await withScratchDatabase(
    'wp18_managed',
    (admin, _maintenance, url) => manage(admin, url.toString(), args),
    { adminUrl, loopbackOnly: true, maxConnections: 4 }
  );
}

main().catch((error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  const detail = error instanceof assert.AssertionError ? error.message : `error ${String(code)}`;
  console.error(`[wp18-managed-harness] failed: ${detail}`);
  process.exit(1);
});
