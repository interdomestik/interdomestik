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
  const external = process.env.PW_EXTERNAL_SERVER === '1';
  const configuredRuntimeUrl = process.env.E2E_SERVER_DATABASE_URL_RLS?.trim();
  // Nightly requests reuse without supplying a running server's login. In local CI,
  // require our launcher to provision and prove the role instead of trusting a listener.
  if (
    !external &&
    e2eDatabaseUrl &&
    !configuredRuntimeUrl &&
    process.env.PW_REUSE_SERVER === '1' &&
    process.env.CI === '1' &&
    process.env.INTERDOMESTIK_LOCAL_E2E === '1'
  ) {
    process.env.PW_REUSE_SERVER = '0';
  }
  const startsManagedServer = !external && process.env.PW_REUSE_SERVER !== '1';
  const e2eServerDatabaseUrlRls =
    startsManagedServer && e2eDatabaseUrl
      ? resolveManagedServerUrl(e2eDatabaseUrl, configuredRuntimeUrl)
      : configuredRuntimeUrl;
  if (!e2eServerDatabaseUrlRls) return '';
  process.env.E2E_SERVER_DATABASE_URL_RLS = e2eServerDatabaseUrlRls;
  const runtimeUrl = '"$E2E_SERVER_DATABASE_URL_RLS"';
  return `E2E_DATABASE_URL_RLS=${runtimeUrl} DATABASE_URL_RLS=${runtimeUrl} REQUIRE_RLS_INTEGRATION=1 `;
}
