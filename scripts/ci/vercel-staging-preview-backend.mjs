import { FORBIDDEN_PREVIEW_KEYS } from './vercel-staging-preview-provider.mjs';

const PROJECT_REF = /^[a-z0-9]{20}$/u;
const RUNTIME_ROLE = 'interdomestik_runtime_rls';

function parsedUrl(value) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function isStagingDatabase(value, ref, role) {
  const url = parsedUrl(value);
  if (
    !url ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !url.password ||
    url.pathname !== '/postgres' ||
    url.hash
  )
    return false;
  for (const [key, setting] of url.searchParams) {
    if (key !== 'sslmode' || !['require', 'verify-ca', 'verify-full'].includes(setting))
      return false;
  }
  if (url.hostname === `db.${ref}.supabase.co`)
    return url.username === role && (!url.port || url.port === '5432');
  if (/^[a-z0-9-]+\.pooler\.supabase\.com$/u.test(url.hostname))
    return url.username === `${role}.${ref}` && ['5432', '6543'].includes(url.port);
  return false;
}

export function assertPreviewPublicBackend(env, url) {
  const ref = env.STAGING_PREVIEW_BOOTSTRAP_SUPABASE_REF;
  const production = env.SUPABASE_PRODUCTION_PROJECT_REF;
  if (!PROJECT_REF.test(ref ?? '') || !PROJECT_REF.test(production ?? '') || ref === production)
    throw new Error('staging-preview-backend-reference-refused');
  if (url !== `https://${ref}.supabase.co`)
    throw new Error('staging-preview-supabase-url-mismatch');
  return ref;
}

export function assertPreviewBackend(env, bindings) {
  const ref = assertPreviewPublicBackend(env, bindings.NEXT_PUBLIC_SUPABASE_URL);
  if (bindings.SUPABASE_PRODUCTION_PROJECT_REF !== env.SUPABASE_PRODUCTION_PROJECT_REF)
    throw new Error('staging-preview-production-reference-mismatch');
  if (bindings.SUPABASE_URL && bindings.SUPABASE_URL !== bindings.NEXT_PUBLIC_SUPABASE_URL)
    throw new Error('staging-preview-supabase-url-mismatch');
  for (const key of FORBIDDEN_PREVIEW_KEYS) {
    if (env[key] || bindings[key]) throw new Error('staging-preview-backend-redis-refused');
  }
  if (!isStagingDatabase(bindings.DATABASE_URL, ref, 'postgres'))
    throw new Error('staging-preview-database-url-mismatch');
  if (!isStagingDatabase(bindings.DATABASE_URL_RLS, ref, RUNTIME_ROLE))
    throw new Error('staging-preview-rls-database-url-mismatch');
}
