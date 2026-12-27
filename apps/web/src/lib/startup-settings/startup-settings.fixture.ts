import type { SettingsEnv } from './setting-rules';

const REF = 'abcdefghijklmnopqrst';
const POOLER = 'aws-0-eu-central-1.pooler.supabase.com:6543';
/** Synthetic, varied and long enough; no environment uses these values. */
const secret = (seed: string) => `${seed}-Qw7eRt9yUi2oPa4sDf6gHj8kLz`;

/** A complete, invented production environment on the door that the code trusts today. */
export function completeProductionEnv(door: string): SettingsEnv {
  return {
    NODE_ENV: 'production',
    VERCEL: '1',
    VERCEL_ENV: 'production',
    INTERDOMESTIK_DEPLOY_ENV: 'production',
    NEXT_PUBLIC_APP_URL: `https://${door}`,
    BETTER_AUTH_URL: `https://${door}`,
    BETTER_AUTH_SECRET: secret('auth01'),
    SHARE_PACK_SECRET: secret('pack02'),
    CLAIM_UPLOAD_INTENT_SECRET: secret('file03'),
    CRON_SECRET: secret('cron04'),
    OTP_RATE_LIMIT_HMAC_SECRET: secret('code05'),
    DEFAULT_PUBLIC_TENANT_ID: 'tenant_mk',
    DATABASE_URL: `postgresql://interdomestik_app.${REF}:fixture@${POOLER}/postgres`,
    DATABASE_URL_RLS: `postgresql://interdomestik_runtime_rls.${REF}:fixture@${POOLER}/postgres`,
    NEXT_PUBLIC_SUPABASE_URL: `https://${REF}.supabase.co`,
    SUPABASE_PRODUCTION_PROJECT_REF: REF,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'fixture_public_key_0000000001',
    SUPABASE_SERVICE_ROLE_KEY: 'fixture_service_key_000000002',
    UPSTASH_REDIS_REST_URL: 'https://fixture-limiter.upstash.io',
    UPSTASH_REDIS_REST_TOKEN: 'fixture_limiter_token_0000001',
    RESEND_API_KEY: 're_fixture0001',
    RESEND_FROM_EMAIL: 'Interdomestik <no-reply@example.test>',
    SENTRY_DSN: 'https://abc123@o1.ingest.example.test/42',
    NEXT_PUBLIC_SENTRY_DSN: 'https://abc123@o1.ingest.example.test/42',
  };
}

export const OTHER_REF = 'zyxwvutsrqponmlkjihg';
