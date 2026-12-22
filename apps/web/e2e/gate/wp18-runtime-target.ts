import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';

export const RUNTIME_LOGIN = 'interdomestik_e2e_runtime';
/** One read-only login per run. The name stays outside every runtime-role pattern. */
export const IDENTITY_LOGIN = /^interdomestik_wp18_identity_[0-9a-f]{12}$/u;

/**
 * Why the managed run may not start with these credentials, or null. `DATABASE_URL` must be exactly
 * this run's identity login and `DATABASE_URL_RLS` the restricted runtime login, on one loopback
 * database. The message names settings, never values.
 */
export function managedCredentialProblem(env: Readonly<NodeJS.Dict<string>>): string | null {
  const { DATABASE_URL, DATABASE_URL_RLS, WP18_IDENTITY_LOGIN = '' } = env;
  if (!env.E2E_SERVER_DATABASE_URL_RLS) return 'requires E2E_SERVER_DATABASE_URL_RLS';
  if (!DATABASE_URL) return 'requires its identity login in DATABASE_URL';
  if (DATABASE_URL_RLS !== env.E2E_SERVER_DATABASE_URL_RLS)
    return 'refuses another credential in DATABASE_URL_RLS';
  const urls = { DATABASE_URL, DATABASE_URL_RLS };
  if (readDisposableTargetClass(urls) !== 'local') return 'requires a loopback database';
  const { admin, rls } = classifySeedTarget(urls).expected;
  if (rls.user !== RUNTIME_LOGIN) return 'requires the restricted login in DATABASE_URL_RLS';
  if (!IDENTITY_LOGIN.test(WP18_IDENTITY_LOGIN) || admin.user !== WP18_IDENTITY_LOGIN)
    return 'requires its identity login in DATABASE_URL';
  if (admin.host !== rls.host || admin.port !== rls.port || admin.database !== rls.database)
    return 'requires both logins on one database';
  return null;
}
