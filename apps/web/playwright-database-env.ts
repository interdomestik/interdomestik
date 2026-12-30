import { managedCredentialProblem } from './e2e/gate/wp18-runtime-target';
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
 * The database environment of the managed WP-18 run: this run's read-only identity login and the
 * restricted runtime login, both given by the harness. The harness keeps the setup credential. Any
 * other posture stops the run before a server starts.
 */
export function configureManagedRuntimeDatabaseEnv(): void {
  const retained = HARNESS_ONLY.filter(name => process.env[name]);
  if (retained.length > 0) {
    throw new Error(`The managed WP-18 run must not receive ${retained.join(', ')}`);
  }
  const problem = managedCredentialProblem(process.env);
  if (problem) throw new Error(`The managed WP-18 run ${problem}`);
  process.env.REQUIRE_RLS_INTEGRATION = '1';
}
