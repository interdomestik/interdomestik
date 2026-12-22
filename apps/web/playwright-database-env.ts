import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';
import { resolveManagedServerUrl } from './e2e/utils/playwright-runtime-url';

/**
 * Assembles the database environment for the Playwright run and returns the shell prefix that
 * gives only the app web server the restricted runtime role. The prefix names the variable
 * instead of embedding its credential because JSON reports serialize webServer settings.
 */
export function configureE2eDatabaseEnv(): string {
  const e2eDatabaseUrl = process.env.E2E_DATABASE_URL?.trim();
  if (e2eDatabaseUrl) {
    process.env.DATABASE_URL = e2eDatabaseUrl;
  }

  if (!process.env.DATABASE_URL) {
    console.log('⚠️ DATABASE_URL not found, using default local fallback.');
    process.env.DATABASE_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
  }

  const e2eDatabaseUrlRls = process.env.E2E_DATABASE_URL_RLS?.trim();
  if (e2eDatabaseUrlRls) {
    process.env.DATABASE_URL_RLS = e2eDatabaseUrlRls;
  } else if (!process.env.DATABASE_URL_RLS) {
    process.env.DATABASE_URL_RLS = process.env.DATABASE_URL;
  }

  // Fixtures keep the setup credential; only the app server runs as the restricted runtime role
  // and must prove that role cannot bypass RLS before its first query.
  const startsManagedServer =
    process.env.PW_EXTERNAL_SERVER !== '1' && process.env.PW_REUSE_SERVER !== '1';
  const configuredRuntimeUrl = process.env.E2E_SERVER_DATABASE_URL_RLS?.trim();
  const e2eServerDatabaseUrlRls =
    startsManagedServer && e2eDatabaseUrl
      ? resolveManagedServerUrl(e2eDatabaseUrl, configuredRuntimeUrl)
      : configuredRuntimeUrl;
  if (!e2eServerDatabaseUrlRls) return '';
  process.env.E2E_SERVER_DATABASE_URL_RLS = e2eServerDatabaseUrlRls;
  const runtimeUrl = '"$E2E_SERVER_DATABASE_URL_RLS"';
  return `E2E_DATABASE_URL_RLS=${runtimeUrl} DATABASE_URL_RLS=${runtimeUrl} REQUIRE_RLS_INTEGRATION=1 `;
}

const RUNTIME_LOGIN = 'interdomestik_e2e_runtime';
/** Names that could carry the setup or observer credential, or change where a driver connects. */
const HARNESS_ONLY = [
  'E2E_DATABASE_URL',
  'E2E_DATABASE_URL_RLS',
  'E2E_OBSERVER_DATABASE_URL',
  'DB_RLS_ROLE',
  'PGHOST',
  'PGHOSTADDR',
  'PGPORT',
  'PGDATABASE',
  'PGUSER',
  'PGUSERNAME',
  'PGPASSWORD',
  'PGSERVICE',
  'PGSERVICEFILE',
  'PGOPTIONS',
];

/**
 * The database environment of the managed WP-18 run. The runner and the app get the restricted
 * runtime URL in both slots and nothing else; the harness keeps the setup credential. Any other
 * posture stops the run before a server starts.
 */
export function configureManagedRuntimeDatabaseEnv(): void {
  const retained = HARNESS_ONLY.filter(name => process.env[name]);
  if (retained.length > 0) {
    throw new Error(`The managed WP-18 run must not receive ${retained.join(', ')}`);
  }
  const runtime = process.env.E2E_SERVER_DATABASE_URL_RLS?.trim();
  if (!runtime) throw new Error('The managed WP-18 run requires E2E_SERVER_DATABASE_URL_RLS');
  const env = { DATABASE_URL: runtime, DATABASE_URL_RLS: runtime };
  if (
    readDisposableTargetClass(env) !== 'local' ||
    classifySeedTarget(env).expected.rls.user !== RUNTIME_LOGIN
  ) {
    throw new Error('The managed WP-18 run requires the restricted login on a loopback database');
  }
  for (const name of ['DATABASE_URL', 'DATABASE_URL_RLS'] as const) {
    if (process.env[name] && process.env[name] !== runtime) {
      throw new Error(`The managed WP-18 run refuses another credential in ${name}`);
    }
    process.env[name] = runtime;
  }
  process.env.REQUIRE_RLS_INTEGRATION = '1';
}
