import type { SeedDriverTarget } from '../seed-target-binding';
import {
  classifySeedTarget,
  type SeedEnvironment,
  type SeedTargetClassification,
} from '../seed-target-classification';
import type { TargetRefusal } from './codes';

const HOSTED_FIRST_BUILD_REF = 'wqfdihmugkesueisnpdy';

function isReviewedHostedTarget({ host, port, user, database }: SeedDriverTarget) {
  return (
    port === 5432 &&
    database === 'postgres' &&
    ((host === `db.${HOSTED_FIRST_BUILD_REF}.supabase.co` && user === 'postgres') ||
      (/^aws-\d+-eu-central-1\.pooler\.supabase\.com$/.test(host) &&
        user === `postgres.${HOSTED_FIRST_BUILD_REF}`))
  );
}

export function firstBuildTargetRefusal(
  env: SeedEnvironment,
  classification: SeedTargetClassification
): TargetRefusal | undefined {
  const {
    expected: { admin, rls },
  } = classifySeedTarget(env, env.NODE_ENV);
  if (classification === 'confirmed-non-local') {
    if (env.REQUIRE_RLS_INTEGRATION === '1') return 'rls-integration-env';
    if (
      env.SEED_TARGET_CONFIRM !== `plan070:${HOSTED_FIRST_BUILD_REF}` ||
      !isReviewedHostedTarget(admin) ||
      !isReviewedHostedTarget(rls)
    )
      return 'first-build-target';
  }
  if (
    admin.host !== rls.host ||
    admin.port !== rls.port ||
    admin.user !== rls.user ||
    admin.database !== rls.database
  )
    return 'split-target';
}
