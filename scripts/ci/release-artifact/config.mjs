import { readFileSync, writeFileSync, lstatSync } from 'node:fs';
import { extractSupabaseProjectRef } from '../../../apps/web/src/lib/supabase-deployment.mjs';
import { HEX, matches } from '../migration-phase/proof.mjs';
import { encode, sha256 } from '../release-identity/entry.mjs';
import { check, exact } from '../release-identity/schema.mjs';
import { parseBytes } from '../release-identity/strict-json.mjs';

export const ORIGINS = Object.freeze({
  staging: 'https://staging.interdomestik.com',
  production: 'https://interdomestik.com',
});
export const PUBLIC_KEYS = [
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_PADDLE_CLIENT_TOKEN',
  'NEXT_PUBLIC_POSTHOG_KEY',
  'NEXT_PUBLIC_SENTRY_DSN',
  'NEXT_PUBLIC_VAPID_PUBLIC_KEY',
  'NEXT_PUBLIC_GTM_ID',
  'NEXT_PUBLIC_META_PIXEL_ID',
];
export const SENTRY_UPLOAD_KEYS = ['SENTRY_ORG', 'SENTRY_PROJECT', 'SENTRY_AUTH_TOKEN'];
const CONFIG = 'CONFIGURATION_REFUSED';
const ISOLATED_PREVIEW = 'prj_K6JBzSUkbezRWQk3TeU58bkRkihx';
const REF = /^[a-z0-9]{20}$/u;
const PUBLIC_VALUE = /^[A-Za-z0-9_.~:/+=@%-]+$/u;
const SETTINGS = [
  'INTERDOMESTIK_DEPLOY_ENV',
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_PRODUCTION_PROJECT_REF',
  'BILLING_TEST_MODE',
  'NEXT_PUBLIC_BILLING_TEST_MODE',
  'CSP_NONCE_MODE',
  'VERCEL_ENV',
  'VERCEL_TARGET_ENV',
  ...PUBLIC_KEYS,
];
const BINDINGS = [
  'deployEnvironment',
  'origin',
  'supabaseUrl',
  'productionRef',
  'billingTestMode',
  'publicBillingTestMode',
  'cspMode',
  'publicKeyFingerprints',
];

export const targetOf = environment => (environment === 'production' ? 'production' : 'preview');

function checkBindings(bindings, environment) {
  exact(bindings, BINDINGS, CONFIG);
  const { deployEnvironment, origin, supabaseUrl, productionRef, cspMode } = bindings;
  const ref = extractSupabaseProjectRef(supabaseUrl);
  check(deployEnvironment === environment && origin === ORIGINS[environment], CONFIG);
  check(matches(REF, ref) && supabaseUrl === `https://${ref}.supabase.co`, CONFIG);
  check(
    matches(REF, productionRef) && (ref === productionRef) === (environment === 'production'),
    CONFIG
  );
  check(bindings.billingTestMode === '0' && bindings.publicBillingTestMode === '0', CONFIG);
  check(['off', 'report'].includes(cspMode), CONFIG);
  exact(bindings.publicKeyFingerprints, PUBLIC_KEYS, CONFIG);
  for (const key of PUBLIC_KEYS) {
    const hash = bindings.publicKeyFingerprints[key];
    check(matches(HEX, hash) || (hash === null && key !== PUBLIC_KEYS[0]), CONFIG);
  }
  return bindings;
}

export function configuration(raw, digest, environment) {
  const profile = parseBytes(Buffer.from(raw ?? ''), 'RELEASE_CONFIG');
  exact(
    profile,
    [
      'version',
      'environment',
      'origin',
      'teamId',
      'projectId',
      'target',
      'production',
      'docker',
      'vercel',
    ],
    CONFIG
  );
  check(
    Object.hasOwn(ORIGINS, environment) &&
      profile.version === 1 &&
      profile.environment === environment,
    CONFIG
  );
  check(
    profile.origin === ORIGINS[environment] && profile.target === targetOf(environment),
    CONFIG
  );
  check(profile.production === (environment === 'production'), CONFIG);
  check(matches(/^team_[a-zA-Z0-9]+$/u, profile.teamId), CONFIG);
  check(
    matches(/^prj_[a-zA-Z0-9]+$/u, profile.projectId) && profile.projectId !== ISOLATED_PREVIEW,
    CONFIG
  );
  checkBindings(profile.docker, environment);
  checkBindings(profile.vercel, environment);
  check(encode(profile.docker).equals(encode(profile.vercel)), CONFIG);
  check(sha256(encode(profile)) === digest, CONFIG);
  return profile;
}

export function profileFromEnv(env) {
  return configuration(env.RELEASE_CONFIG, env.RELEASE_CONFIG_SHA256, env.RELEASE_ENVIRONMENT);
}

function fingerprint(value) {
  if (value === undefined || value === '') return null;
  check(matches(PUBLIC_VALUE, value) && value.length <= 4096, CONFIG);
  return sha256(value);
}

export function measure(profile, builder, env) {
  check(builder === 'docker' || builder === 'vercel', CONFIG);
  for (const key of ['VERCEL_ENV', 'VERCEL_TARGET_ENV']) {
    check(env[key] === undefined || (builder === 'vercel' && env[key] === profile.target), CONFIG);
  }
  const bindings = checkBindings(
    {
      deployEnvironment: env.INTERDOMESTIK_DEPLOY_ENV,
      origin: env.NEXT_PUBLIC_APP_URL,
      supabaseUrl: env.NEXT_PUBLIC_SUPABASE_URL,
      productionRef: env.SUPABASE_PRODUCTION_PROJECT_REF,
      billingTestMode: env.BILLING_TEST_MODE ?? '0',
      publicBillingTestMode: env.NEXT_PUBLIC_BILLING_TEST_MODE ?? '0',
      cspMode: env.CSP_NONCE_MODE ?? 'off',
      publicKeyFingerprints: Object.fromEntries(
        PUBLIC_KEYS.map(key => [key, fingerprint(env[key])])
      ),
    },
    profile.environment
  );
  check(encode(bindings).equals(encode(profile[builder])), CONFIG);
  return bindings;
}

export function assertBuildEnvironment(profile, builder, env) {
  check(!SENTRY_UPLOAD_KEYS.some(key => env[key]) && !env.SENTRY_VALIDATE_SOURCEMAPS, CONFIG);
  if (builder === 'vercel') {
    check(env.VERCEL_ENV === profile.target && env.VERCEL_TARGET_ENV === profile.target, CONFIG);
  }
  return measure(profile, builder, env);
}

export function verifyProject(file, profile) {
  const project = parseBytes(readFileSync(file), 'VERCEL_PROJECT', 65_536);
  check(project.orgId === profile.teamId && project.projectId === profile.projectId, CONFIG);
}

function pulledSettings(source) {
  const parsed = Object.create(null);
  const seen = new Set();
  for (const row of source.split(/\r?\n/u)) {
    const line = row.trim();
    if (!line || line.startsWith('#')) continue;
    const match = /^(?:export\s+)?([A-Za-z_]\w*)\s*=\s*((?:(?!\s).*)?)$/u.exec(line);
    check(match && !seen.has(match[1]), CONFIG);
    const [, key, raw] = match;
    seen.add(key);
    if (!SETTINGS.includes(key)) continue;
    const quoted = /^(["'])(.*)\1$/u.exec(raw);
    const value = quoted ? quoted[2] : raw;
    check(value === '' || matches(PUBLIC_VALUE, value), CONFIG);
    parsed[key] = value;
  }
  return parsed;
}

// Rebuild the file consumed by the CLI from admitted settings only. Even unknown spellings of
// upload settings and pulled operational credentials cannot become build inputs.
export function preparePulledEnvironment(file, inherited, profile) {
  const info = lstatSync(file);
  check(info.isFile() && info.size <= 1_048_576, CONFIG);
  const parsed = pulledSettings(readFileSync(file, 'utf8'));
  measure(profile, 'vercel', parsed);
  for (const key of SETTINGS) {
    if (Object.hasOwn(inherited, key) && Object.hasOwn(parsed, key)) {
      check(inherited[key] === parsed[key], CONFIG);
    }
  }
  writeFileSync(
    file,
    Object.entries(parsed)
      .map(([key, value]) => `${key}="${value}"\n`)
      .join(''),
    { mode: 0o600 }
  );
  return parsed;
}
