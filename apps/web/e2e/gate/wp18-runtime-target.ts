import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';

export const RUNTIME_LOGIN = 'interdomestik_e2e_runtime';

/** True for a loopback disposable database opened with exactly the restricted runtime login. */
export function isRestrictedLoopbackUrl(url: string): boolean {
  const env = { DATABASE_URL: url, DATABASE_URL_RLS: url };
  return (
    readDisposableTargetClass(env) === 'local' &&
    classifySeedTarget(env).expected.rls.user === RUNTIME_LOGIN
  );
}
