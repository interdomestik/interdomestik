// WP-18 managed run, S2b. Owns the setup credential on an exclusively assigned disposable cluster:
// it migrates and seeds one generated database, provisions and attests the restricted runtime
// login, then creates and attests one read-only identity login for this run. The built app gets
// those two logins and nothing else, so it reads sessions and tenants on its ordinary paths.
//
//   E2E_DATABASE_URL=<superuser on an empty PostgreSQL 17.12 cluster, 127.0.0.1 with a port> \
//     node --import tsx e2e/gate/wp18-managed-harness.ts [--list] --project=gate-ks-sq \
//     e2e/gate/staff-member-import.spec.ts
//
// VIS_OUT=<absolute folder> also keeps the pictures of the nine-column preview there.
import assert from 'node:assert/strict';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { resolvePlaywrightNetwork } from '../../playwright-network';
import {
  effects,
  seedPopulation,
  verifyInventory,
} from '../../src/actions/member-import/__tests__/wp18-action.fixture';
import {
  assertAbsent,
  assertResultsClean,
  attestRuntime,
  credentialForms,
  forcedPolicies,
  refusedLaunches,
} from './wp18-harness-attestation';
import { withExclusiveCluster } from './wp18-harness-cluster';
import { loadAuth, serve, writeStates } from './wp18-harness-identity';
import { attestIdentity, withIdentityLogin, type IdentityLogin } from './wp18-harness-login';
import {
  assertCompleteRun,
  describeSightings,
  observeRunner,
  requestedProjects,
  serverReady,
  withTestedHead,
} from './wp18-harness-run';
import { RUNTIME_LOGIN } from './wp18-runtime-target';

const WEB = path.resolve(__dirname, '../..');
const ROOT = path.resolve(WEB, '../..');
const MIGRATIONS = path.join(ROOT, 'packages/database/drizzle');
const RESULTS = path.join(WEB, 'test-results/wp18');

type Logins = Readonly<{ identity: Pick<IdentityLogin, 'role' | 'url'>; runtimeUrl: string }>;
type Setup = Readonly<{
  admin: DisposableClient;
  setupUrl: string;
  adminUrl: string;
  /** The commit under test, read once when the run starts. */
  head: string;
}>;

/** Everything the Playwright runner and launcher may inherit. */
function runnerEnvironment(
  { identity, runtimeUrl }: Logins,
  settings: Readonly<Record<string, string>>
): NodeJS.ProcessEnv {
  // VIS_OUT is the picture folder of the nine-column case. The launcher gives it to no app.
  const names = ['PATH', 'HOME', 'TMPDIR', 'LANG', 'PLAYWRIGHT_BROWSERS_PATH', 'VIS_OUT'];
  const inherited = names.flatMap(name => (process.env[name] ? [[name, process.env[name]]] : []));
  return {
    ...Object.fromEntries(inherited),
    NODE_ENV: 'test',
    PW_PORT: process.env.PW_PORT ?? '3000',
    PW_EXTERNAL_SERVER: '0',
    PW_REUSE_SERVER: '0',
    WP18_MANAGED_RUNTIME_ONLY: '1',
    WP18_IDENTITY_LOGIN: identity.role,
    DATABASE_URL: identity.url,
    DATABASE_URL_RLS: runtimeUrl,
    E2E_SERVER_DATABASE_URL_RLS: runtimeUrl,
    REQUIRE_RLS_INTEGRATION: '1',
    ...settings,
  };
}

const currentHead = () =>
  execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();

let runner: ChildProcess | undefined;
let interrupted = false;
// An interrupted run fails, but still removes its database and logins.
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
  process.on(signal, () => {
    interrupted = true;
    runner?.kill('SIGTERM');
  });

/** Runs Playwright and, on the way, reads the real environment of the app it starts. */
async function playwright(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  watch: Parameters<typeof observeRunner>[2] & { pidFile?: string } = {}
) {
  assert.ok(!interrupted, 'the managed run was interrupted');
  const cli = path.join(WEB, 'node_modules/@playwright/test/cli.js');
  const child = spawn(
    process.execPath,
    [cli, 'test', '--config=playwright.wp18.config.ts', '--retries=0', ...args],
    { cwd: WEB, env, stdio: 'inherit' }
  );
  runner = child;
  return observeRunner(child, watch.pidFile ?? '', watch);
}

async function runManaged(
  { admin, setupUrl, adminUrl, head }: Setup,
  logins: Logins & { identity: IdentityLogin },
  directory: string,
  args: readonly string[]
) {
  const { BASE_URL: origin, PORT: port } = resolvePlaywrightNetwork({
    PW_PORT: process.env.PW_PORT,
  });
  const canary = `wp18-setup-canary-${randomBytes(16).toString('hex')}`;
  const secret = randomBytes(32).toString('base64url');
  const key = randomBytes(32).toString('hex');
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
  // One seat of the company's year for each company member that the managed cases submit.
  const ks = await seedPopulation(admin, 'tenant_ks', 4);
  const mk = await seedPopulation(admin, 'tenant_mk', 4);
  await verifyInventory(admin, ks);
  await verifyInventory(admin, mk);
  const maintenance = new URL(adminUrl).pathname.slice(1);
  const identityProof = await attestIdentity(admin, logins.identity, maintenance);
  const auth = await loadAuth();
  await writeStates(auth, directory, origin, ks, 'ks');
  await writeStates(auth, directory, origin, mk, 'mk');

  const run = randomUUID();
  const pidFile = path.join(directory, 'pid');
  const env = runnerEnvironment(logins, {
    BETTER_AUTH_SECRET: secret,
    MEMBER_IMPORT_HMAC_KEY_V1: key,
    WP18_MANAGED_RUN_ID: run,
    WP18_OBSERVER_SOCKET: path.join(directory, 'o'),
    WP18_STATE_DIR: directory,
    WP18_TESTED_HEAD: head,
  });
  // For the test runner only: committed counts, and the identity outage of one case.
  const observer = await serve(path.join(directory, 'o'), async ({ operation, run: asked }) => {
    if (asked !== run) return null;
    if (operation === 'effects') return effects(admin);
    if (operation === 'refuse-sessions') await logins.identity.refuseSessions();
    else if (operation === 'restore-sessions') await logins.identity.restoreSessions();
    else return null;
    return { done: operation };
  });
  try {
    const refusals = refusedLaunches(env, setupUrl, pidFile);
    const before = await effects(admin);
    // The run identifier and both logins are the positive control: the real child was read.
    const { code, app, sightings } = await playwright(
      args,
      { ...env, WP18_MANAGED_PID_FILE: pidFile },
      {
        pidFile,
        markers: [run, logins.identity.role, RUNTIME_LOGIN],
        ready: signal => serverReady(port, signal),
      }
    );
    const observed = describeSightings(sightings);
    console.log(`[wp18-managed-harness] app process, ${observed}`);

    const setup = [canary, ...credentialForms(setupUrl), ...credentialForms(adminUrl)];
    assert.ok(app, `the standalone child environment was not observed: ${observed}`);
    assertAbsent('the app process', app, [...setup, 'E2E_DATABASE_URL=']);
    const passwords = [logins.identity.url, logins.runtimeUrl].map(url => new URL(url).password);
    const filesChecked = assertResultsClean(RESULTS, [...setup, ...passwords, secret, key]);

    assert.equal(code, 0, 'the managed Playwright run failed');
    const report = JSON.parse(readFileSync(path.join(RESULTS, 'report.json'), 'utf8'));
    const complete = assertCompleteRun(report, requestedProjects(args));
    const { stats } = report;
    const after = await effects(admin);
    return { refusals, observed, before, after, stats, ...complete, filesChecked, identityProof };
  } finally {
    await new Promise(resolve => observer.close(resolve));
  }
}

async function manage(setup: Setup, args: readonly string[]) {
  const { admin, setupUrl } = setup;
  await migrateJournal(admin, MIGRATIONS);
  const { provisionE2eRuntimeRole } = await import('../../../../scripts/e2e-runtime-role.mjs');
  const runtimeUrl: string = await provisionE2eRuntimeRole({
    adminUrl: setupUrl,
    runtimeUrl: undefined,
  });
  const runtimeProof = await attestRuntime(runtimeUrl);
  const forced = await forcedPolicies(admin);
  const directory = mkdtempSync(path.join(tmpdir(), 'wp18-'));
  try {
    chmodSync(directory, 0o700);
    const proof = await withIdentityLogin(admin, setupUrl, identity =>
      runManaged(setup, { identity, runtimeUrl }, directory, args)
    );
    const [server] = await admin`select current_setting('server_version') as version`;
    return { postgres: server.version, runtimeProof, forced, ...proof };
  } finally {
    // Better Auth opened the application pools in this process; they would block the drop. Neither
    // cleanup may keep the other from running.
    const pools = globalThis as typeof globalThis & {
      queryClientAdmin?: DisposableClient;
      queryClientRls?: DisposableClient;
    };
    const opened = [...new Set([pools.queryClientAdmin, pools.queryClientRls])];
    try {
      await Promise.all(opened.map(pool => pool?.end({ timeout: 5 })));
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
}

async function list(args: readonly string[]) {
  // Discovery needs the same environment shape and opens no connection.
  const role = `interdomestik_wp18_identity_${'0'.repeat(12)}`;
  const url = (login: string) =>
    `postgresql://${login}:list-only-no-connection@127.0.0.1:5432/interdomestik_test`;
  const logins = { identity: { role, url: url(role) }, runtimeUrl: url(RUNTIME_LOGIN) };
  const none = { WP18_STATE_DIR: '/nonexistent', WP18_OBSERVER_SOCKET: '/nonexistent' };
  const env = runnerEnvironment(logins, { WP18_MANAGED_RUN_ID: randomUUID(), ...none });
  process.exitCode = (await playwright(args, env)).code;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--list')) return list(args);
  requestedProjects(args);
  const adminUrl = process.env.E2E_DATABASE_URL ?? '';
  const { hostname, port } = new URL(adminUrl);
  assert.ok(hostname === '127.0.0.1' && port, 'E2E_DATABASE_URL must name 127.0.0.1 and a port');
  credentialForms(adminUrl);
  rmSync(RESULTS, { recursive: true, force: true });
  mkdirSync(RESULTS, { recursive: true });
  const evidence = await withTestedHead(currentHead, head =>
    withDisposableClient(adminUrl, { applicationName: 'wp18_managed_cluster' }, cluster =>
      withExclusiveCluster(cluster, () =>
        withScratchDatabase(
          'wp18_managed',
          (admin, _maintenance, url) =>
            manage({ admin, setupUrl: url.toString(), adminUrl, head }, args),
          { adminUrl, loopbackOnly: true, maxConnections: 4 }
        )
      )
    )
  );
  // Written last: the file exists only when every proof and the whole cleanup succeeded.
  const complete = { ...evidence, cleanup: 'database and logins removed' };
  writeFileSync(path.join(RESULTS, 'evidence.json'), JSON.stringify(complete, null, 2) + '\n');
}

/** Our own assertion messages name no value. Any other error is reduced to its code. */
function describe(error: unknown): string {
  if (error instanceof AggregateError) return error.errors.map(describe).join('; ');
  if (error instanceof assert.AssertionError) return error.message;
  const { code, name } = error as { code?: unknown; name?: unknown };
  return `${String(name)} ${typeof code === 'string' ? code : 'without a code'}`;
}
main().catch((error: unknown) => {
  console.error(`[wp18-managed-harness] failed: ${describe(error)}`);
  process.exit(1);
});
