// WP-18 managed run, S2b. Owns the setup credential: it migrates and seeds one scratch database,
// provisions and attests the restricted login, signs the fixture actors in through Better Auth and
// answers two fixed fixture reads on a private socket. The runner and the built app start with an
// allowlisted environment and never receive the setup credential.
//
//   E2E_DATABASE_URL=<disposable PostgreSQL 17.12> \
//     node --conditions=react-server --import tsx e2e/gate/wp18-managed-harness.ts [--list] \
//     e2e/gate/staff-member-import.spec.ts
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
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
import { createServer, type Server } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../../packages/database/src/disposable-client';
import {
  migrateJournal,
  withScratchDatabase,
} from '../../../../packages/database/test/pg/scratch-database';
import {
  effects,
  seedPopulation,
  signIn,
  verifyInventory,
  type FixtureActor,
  type SeededPopulation,
} from '../../src/actions/member-import/wp18-action.fixture';

const WEB = path.resolve(__dirname, '../..');
const ROOT = path.resolve(WEB, '../..');
const MIGRATIONS = path.join(ROOT, 'packages/database/drizzle');
const RESULTS = path.join(WEB, 'test-results/wp18');
const SERVER = path.join(__dirname, 'wp18-managed-server.mjs');
const RUNTIME_LOGIN = 'interdomestik_e2e_runtime';
const SIGNED_IN: readonly FixtureActor[] = ['staff', 'peer', 'direct', 'idle', 'agent', 'decider'];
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

/** One JSON line in, one JSON reply out. A refused or malformed request gets no answer at all. */
function serve(
  socketPath: string,
  answer: (request: Record<string, unknown>) => Promise<object | null>
): Promise<Server> {
  const server = createServer({ allowHalfOpen: true }, socket => {
    let text = '';
    socket.setTimeout(5_000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('data', chunk => {
      text += chunk.toString('utf8');
      if (text.length > 16 * 1024) socket.destroy();
    });
    socket.on('end', () => {
      void Promise.resolve()
        .then(() => answer(JSON.parse(text)))
        .then(reply => (reply ? socket.end(JSON.stringify(reply)) : socket.destroy()))
        .catch(() => socket.destroy());
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, () => {
      chmodSync(socketPath, 0o600);
      resolve(server);
    });
  });
}

type Identity = Awaited<ReturnType<typeof loadIdentity>>;
/** The app's own Better Auth and active-tenant adapters, bound to the harness connection. */
async function loadIdentity() {
  const { auth } = await import('../../src/lib/auth');
  const { readActiveTenantId } = await import('@interdomestik/database');
  return { auth, readActiveTenantId };
}

async function fixtureSession(
  { auth }: Identity,
  populations: readonly SeededPopulation[],
  host: string,
  cookie: string
) {
  const found = await auth.api.getSession({
    headers: new Headers({ host, cookie }),
    query: { disableCookieCache: true, disableRefresh: true },
  });
  const known = populations.some(population =>
    SIGNED_IN.some(actor => population.actorId(actor) === found?.user.id)
  );
  if (!found || !known) return null;
  const { session, user } = found;
  return {
    session: {
      id: session.id,
      userId: session.userId,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      expiresAt: session.expiresAt,
    },
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
      role: user.role,
      tenantId: user.tenantId,
      branchId: user.branchId ?? null,
      agentId: user.agentId ?? null,
      memberNumber: user.memberNumber ?? null,
      referralCode: user.referralCode ?? null,
      tenantClassificationPending: user.tenantClassificationPending ?? false,
    },
  };
}

async function writeStates(
  identity: Identity,
  directory: string,
  origin: string,
  population: SeededPopulation,
  tenant: string
) {
  for (const actor of SIGNED_IN) {
    const header = await signIn(
      identity.auth,
      population.email(actor),
      population.password,
      origin
    );
    const cookies = header.split('; ').map(pair => {
      const split = pair.indexOf('=');
      return {
        name: pair.slice(0, split),
        value: pair.slice(split + 1),
        domain: `${tenant}.127.0.0.1.nip.io`,
        path: '/',
        expires: -1,
        httpOnly: true,
        secure: false,
        sameSite: 'Lax' as const,
      };
    });
    const file = path.join(directory, `${tenant}-${actor}.json`);
    writeFileSync(file, JSON.stringify({ cookies, origins: [] }), { mode: 0o600 });
  }
}

/** The login the app uses for everything: restricted, and refused on the identity tables. */
async function attestRuntime(runtimeUrl: string) {
  return withDisposableClient(
    runtimeUrl,
    { applicationName: 'wp18_managed_runtime_probe' },
    async login => {
      const [users] = await login`select session_user::text as "sessionUser",
        current_user::text as "currentUser"`;
      assert.deepEqual({ ...users }, { sessionUser: RUNTIME_LOGIN, currentUser: RUNTIME_LOGIN });
      await assert.rejects(login`select id from public.session limit 1`, { code: '42501' });
      await assert.rejects(login`select id from public.tenants limit 1`, { code: '42501' });
      return { ...users, identityReads: '42501' };
    }
  );
}

async function forcedPolicies(admin: DisposableClient) {
  const rows = await admin<{ table: string; forced: boolean; grants: string }[]>`
    select c.relname as table, c.relrowsecurity and c.relforcerowsecurity as forced,
      concat_ws(',', case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'SELECT') then 'select' end,
        case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'INSERT') then 'insert' end,
        case when has_any_column_privilege(${RUNTIME_LOGIN}, c.oid, 'UPDATE') then 'update' end,
        case when has_table_privilege(${RUNTIME_LOGIN}, c.oid, 'DELETE') then 'delete' end) as grants
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relname = any(${[
      'membership_import_assignments',
      'membership_import_lists',
      'membership_import_receipts',
      'membership_import_rows',
      'membership_prior_paid_list_revisions',
      'sponsor_contract_year_seats',
      'sponsor_contract_years',
    ]}) order by 1`;
  assert.equal(rows.length, 7);
  assert.ok(rows.every(row => row.forced && !row.grants.includes('delete')));
  return rows.map(row => ({ ...row }));
}

/** The real child environment and arguments, as the operating system reports them. */
function childProcessText(pid: string) {
  if (process.platform === 'linux')
    return ['environ', 'cmdline']
      .map(name => readFileSync(`/proc/${pid}/${name}`, 'utf8'))
      .join('\0');
  return execFileSync('ps', ['eww', '-o', 'command=', '-p', pid], { encoding: 'utf8' });
}

function refusedLaunches(env: NodeJS.ProcessEnv, setupUrl: string, pidFile: string) {
  const runtime = env.E2E_SERVER_DATABASE_URL_RLS;
  for (const [name, patch] of [
    ['a missing runtime URL', { E2E_SERVER_DATABASE_URL_RLS: undefined }],
    ['a setup URL in the runtime slot', { E2E_SERVER_DATABASE_URL_RLS: setupUrl }],
    ['a setup URL in the admin slot', { DATABASE_URL: setupUrl }],
    ['a retained harness URL', { E2E_DATABASE_URL: setupUrl }],
  ] as const) {
    const run = spawnSync(process.execPath, [SERVER], {
      cwd: WEB,
      env: { ...env, ...patch, WP18_MANAGED_PID_FILE: pidFile },
      encoding: 'utf8',
      timeout: 30_000,
    });
    assert.notEqual(run.status, 0, name);
    assert.ok(!existsSync(pidFile), `${name} started the app`);
    assert.ok(![runtime, setupUrl].some(url => url && run.stderr.includes(url)), name);
  }
}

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
    const hosts = new Set(
      ['127.0.0.1', 'ks.127.0.0.1.nip.io', 'mk.127.0.0.1.nip.io'].map(host => `${host}:${port}`)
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
    const env = runnerEnvironment(runtimeUrl, {
      BETTER_AUTH_SECRET: secret,
      MEMBER_IMPORT_HMAC_KEY_V1: randomBytes(32).toString('hex'),
      WP18_MANAGED_RUN_ID: run,
      WP18_MANAGED_SOCKET: sockets.fixture,
      WP18_OBSERVER_SOCKET: sockets.observer,
      WP18_STATE_DIR: directory,
    });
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
