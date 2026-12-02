import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';
import { resolveE2eRuntimeUrl } from '../../../../packages/database/src/testing/e2e-runtime-url.cjs';

export function resolveManagedServerUrl(
  adminUrl: string,
  configuredRuntimeUrl: string | undefined
) {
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
