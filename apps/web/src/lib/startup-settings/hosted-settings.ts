import type { HostedAuthEnvironment } from '../auth/deployment-hosts';
import { hostedAuthHosts } from '../auth/deployment-hosts';
import { resolveEvidenceBucketName } from '../storage/evidence-bucket';
import { resolvePolicyBucketName } from '../storage/tenant-prefix';
import { coerceTenantId, type TenantId } from '../tenant/tenant-hosts';
import {
  databaseAddress,
  exactHttpsOrigin,
  isSenderAddress,
  projectRefOf,
  secretReason,
  type SettingProblem,
  type SettingReason,
  type SettingsEnv,
} from './setting-rules';

/** Each has a value of its own (MAIN-14): none may stand in for another. */
export const OWN_SECRETS = [
  'BETTER_AUTH_SECRET',
  'SHARE_PACK_SECRET',
  'CLAIM_UPLOAD_INTENT_SECRET',
  'CRON_SECRET',
  'OTP_RATE_LIMIT_HMAC_SECRET',
] as const;

/** The one entity that the pilot opens for: Interdomestik Skopje (DIRECTION.md, part 8, line 8). */
export const PILOT_ENTITY: TenantId = 'tenant_mk';

/** Settings that only a test, a seed or a developer machine uses. */
const REFUSED = /^(?:E2E_\w+|SEED_TARGET_CONFIRM|CRON_BYPASS_SECRET_IN_DEV|DB_RLS_ROLE)$/u;

/** Public values are compiled into the browser code: the running value must be the same one. */
export const PUBLIC_BUILD_NAMES = [
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SENTRY_DSN',
] as const;

/** Each may be absent, which means the default bucket; the application's own rule reads it. */
const BUCKETS = {
  NEXT_PUBLIC_SUPABASE_EVIDENCE_BUCKET: resolveEvidenceBucketName,
  NEXT_PUBLIC_SUPABASE_POLICY_BUCKET: resolvePolicyBucketName,
} as const;

/** The public values that the caller reads literally, so that the compiled ones are compared. */
export type BuiltSettings = Readonly<
  Record<(typeof PUBLIC_BUILD_NAMES)[number] | keyof typeof BUCKETS, string | undefined>
>;

const SIMPLE_RULES: Readonly<Record<string, RegExp>> = {
  RESEND_API_KEY: /^re_\w{8,}$/u,
  SENTRY_DSN: /^https:\/\/\w+@[\w.-]+\/\d+$/u,
  NEXT_PUBLIC_SENTRY_DSN: /^https:\/\/\w+@[\w.-]+\/\d+$/u,
  NEXT_PUBLIC_SUPABASE_ANON_KEY: /^[\w.-]{20,}$/u,
  SUPABASE_SERVICE_ROLE_KEY: /^[\w.-]{20,}$/u,
  UPSTASH_REDIS_REST_TOKEN: /^\S{20,}$/u,
};

/** Every name that must hold a value, for the report and for the owner's list. */
export const REQUIRED_NAMES: readonly string[] = [
  ...OWN_SECRETS,
  ...Object.keys(SIMPLE_RULES),
  'RESEND_FROM_EMAIL',
  'BETTER_AUTH_URL',
  'DATABASE_URL',
  'DATABASE_URL_RLS',
  'DEFAULT_PUBLIC_TENANT_ID',
  'INTERDOMESTIK_DEPLOY_ENV',
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_PRODUCTION_PROJECT_REF',
  'UPSTASH_REDIS_REST_URL',
];

function presence(value: string | undefined, valid: boolean): SettingReason | null {
  if (!value?.trim()) return 'missing';
  return valid ? null : 'malformed';
}

function secretProblems(env: SettingsEnv): SettingProblem[] {
  return OWN_SECRETS.flatMap((name, index) => {
    const reason = secretReason(env[name]);
    if (reason) return [{ name, reason }];
    const repeated = OWN_SECRETS.slice(0, index).some(other => env[other] === env[name]);
    return repeated ? [{ name, reason: 'same value as another secret' as const }] : [];
  });
}

function originProblems(env: SettingsEnv, hosts: readonly string[]): SettingProblem[] {
  const problems: SettingProblem[] = [];
  for (const name of ['NEXT_PUBLIC_APP_URL', 'BETTER_AUTH_URL', 'NEXT_PUBLIC_SITE_URL']) {
    const value = env[name];
    if (name === 'NEXT_PUBLIC_SITE_URL' && !value) continue;
    const origin = exactHttpsOrigin(value);
    const reason = presence(value, origin !== null);
    if (reason) problems.push({ name, reason });
    else if (origin && !hosts.includes(origin.hostname)) {
      problems.push({ name, reason: 'host not trusted' });
    } else if (origin?.origin !== exactHttpsOrigin(env.NEXT_PUBLIC_APP_URL)?.origin) {
      problems.push({ name, reason: 'differs from the other origin' });
    }
  }
  const foreign = (env.BETTER_AUTH_TRUSTED_ORIGINS ?? '')
    .split(',')
    .map(entry => entry.trim())
    .filter(Boolean)
    .some(entry => !hosts.includes(exactHttpsOrigin(entry)?.hostname ?? ''));
  if (foreign) problems.push({ name: 'BETTER_AUTH_TRUSTED_ORIGINS', reason: 'host not trusted' });
  return problems;
}

function databaseProblems(env: SettingsEnv, projectRef: string | null): SettingProblem[] {
  const problems: SettingProblem[] = [];
  const privileged = databaseAddress(env.DATABASE_URL);
  for (const name of ['DATABASE_URL', 'DATABASE_URL_RLS']) {
    const address = databaseAddress(env[name]);
    const reason = presence(env[name], address !== null);
    if (reason || !address) {
      problems.push({ name, reason: reason ?? 'malformed' });
      continue;
    }
    if (!projectRef || address.projectRef !== projectRef) {
      problems.push({ name, reason: 'other project' });
    }
    if (!address.transactionPooler) {
      problems.push({ name, reason: 'not the transaction pooler' });
    }
    if (name === 'DATABASE_URL_RLS' && address.login === privileged?.login) {
      problems.push({ name, reason: 'same login as the privileged address' });
    }
    if (privileged && address.database !== privileged.database) {
      problems.push({ name, reason: 'other database than the privileged address' });
    }
  }
  return problems;
}

function projectProblems(
  env: SettingsEnv,
  release: HostedAuthEnvironment,
  projectRef: string | null
): SettingProblem[] {
  const problems: SettingProblem[] = [];
  const project = presence(env.NEXT_PUBLIC_SUPABASE_URL, projectRef !== null);
  if (project) problems.push({ name: 'NEXT_PUBLIC_SUPABASE_URL', reason: project });
  const name = 'SUPABASE_PRODUCTION_PROJECT_REF';
  const production = env[name];
  const reason = presence(production, /^[a-z]{20}$/u.test(production ?? ''));
  if (reason) problems.push({ name, reason });
  else if (projectRef && (production === projectRef) !== (release === 'production')) {
    problems.push({ name, reason: 'other project' });
  }
  if (
    env.SUPABASE_SERVICE_ROLE_KEY &&
    env.SUPABASE_SERVICE_ROLE_KEY === env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    problems.push({ name: 'SUPABASE_SERVICE_ROLE_KEY', reason: 'same value as another secret' });
  }
  return problems;
}

function tenantReason(value: string | undefined): SettingReason | null {
  const reason = presence(value, coerceTenantId(value) === value);
  return reason ?? (value === PILOT_ENTITY ? null : 'not the pilot entity');
}

/** Some code reads the running value and some the compiled one: both must name one valid bucket. */
function bucketProblems(env: SettingsEnv, built: SettingsEnv): SettingProblem[] {
  return Object.entries(BUCKETS).flatMap(([name, resolve]): SettingProblem[] => {
    // Absent at the build: the literal readers see the running value. Compiled in empty: they fall back to the default.
    const values = [env[name], built[name] ?? env[name]];
    if (values.some(value => value !== value?.trim())) return [{ name, reason: 'malformed' }];
    try {
      const [running, compiled] = values.map(value =>
        resolve({ NODE_ENV: 'production', [name]: value })
      );
      return running === compiled ? [] : [{ name, reason: 'differs from the build' }];
    } catch {
      return [{ name, reason: 'malformed' }];
    }
  });
}

/**
 * Checks every setting that a hosted release needs and answers with names and reasons only.
 * `built` holds the public values that the build compiled in.
 */
export function hostedSettingProblems(
  env: SettingsEnv,
  release: HostedAuthEnvironment,
  built: SettingsEnv = {}
): SettingProblem[] {
  const effective: SettingsEnv = {
    ...env,
    ...Object.fromEntries(PUBLIC_BUILD_NAMES.map(name => [name, env[name] || built[name]])),
  };
  const problems = [
    ...secretProblems(effective),
    ...originProblems(effective, hostedAuthHosts(release)),
  ];
  const add = (name: string, reason: SettingReason | null) => {
    if (reason) problems.push({ name, reason });
  };
  const projectRef = projectRefOf(effective.NEXT_PUBLIC_SUPABASE_URL);
  problems.push(
    ...databaseProblems(effective, projectRef),
    ...projectProblems(effective, release, projectRef),
    ...bucketProblems(env, built)
  );
  for (const [name, rule] of Object.entries(SIMPLE_RULES)) {
    add(name, presence(effective[name], rule.test(effective[name] ?? '')));
  }
  const sender = effective.RESEND_FROM_EMAIL;
  add('RESEND_FROM_EMAIL', presence(sender, isSenderAddress(sender ?? '')));
  const limiter = effective.UPSTASH_REDIS_REST_URL;
  add('UPSTASH_REDIS_REST_URL', presence(limiter, exactHttpsOrigin(limiter) !== null));
  add('DEFAULT_PUBLIC_TENANT_ID', tenantReason(effective.DEFAULT_PUBLIC_TENANT_ID));
  const target = effective.INTERDOMESTIK_DEPLOY_ENV;
  add('INTERDOMESTIK_DEPLOY_ENV', presence(target, target === release));
  for (const name of Object.keys(effective)) {
    if (effective[name] && REFUSED.test(name)) add(name, 'not allowed');
  }
  for (const name of PUBLIC_BUILD_NAMES) {
    if (env[name] && built[name] && env[name] !== built[name]) add(name, 'differs from the build');
  }
  return problems;
}
