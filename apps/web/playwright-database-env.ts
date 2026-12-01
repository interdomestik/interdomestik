import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';
import { resolveE2eRuntimeUrl } from '../../scripts/e2e-runtime-url.mjs';

function resolveManagedServerUrl(adminUrl: string, configuredRuntimeUrl: string | undefined) {
  const workerEnv = { ...process.env, DATABASE_URL: adminUrl };
  if (readDisposableTargetClass(workerEnv) !== 'local') {
    throw new Error('Managed Playwright requires a disposable local database');
  }
  const { admin, rls: worker } = classifySeedTarget(workerEnv).expected;
  if (
    admin.database !== 'interdomestik_test' &&
    !(admin.database === 'postgres' && admin.port === 54322)
  ) {
    throw new Error('Managed Playwright requires a disposable local database');
  }

  const runtimeUrl = resolveE2eRuntimeUrl(adminUrl, configuredRuntimeUrl);
  const serverEnv = { ...workerEnv, DATABASE_URL_RLS: runtimeUrl };
  const { rls: server } = classifySeedTarget(serverEnv).expected;
  const sameDatabase = (target: typeof admin) =>
    target.host === admin.host && target.port === admin.port && target.database === admin.database;
  if (
    !sameDatabase(worker) ||
    !sameDatabase(server) ||
    server.user === admin.user ||
    ![admin.user, server.user].includes(worker.user)
  ) {
    throw new Error('Managed Playwright requires distinct logins on the same disposable database');
  }
  return runtimeUrl;
}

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
