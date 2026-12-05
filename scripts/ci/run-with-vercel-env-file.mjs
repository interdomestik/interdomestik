import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

export const PREVIEW_PROJECT_ID = 'prj_K6JBzSUkbezRWQk3TeU58bkRkihx';
export const BACKEND_KEYS = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'DATABASE_URL',
  'DATABASE_URL_RLS',
  'SUPABASE_PRODUCTION_PROJECT_REF',
];

export const FORBIDDEN_PREVIEW_KEYS = ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'];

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
  const ref = assertPreviewPublicBackend(env, bindings.supabaseUrl);
  if (bindings.productionRef !== env.SUPABASE_PRODUCTION_PROJECT_REF)
    throw new Error('staging-preview-production-reference-mismatch');
  if (bindings.serviceUrl && bindings.serviceUrl !== bindings.supabaseUrl)
    throw new Error('staging-preview-supabase-url-mismatch');
  if (!isStagingDatabase(bindings.databaseUrl, ref, 'postgres'))
    throw new Error('staging-preview-database-url-mismatch');
  if (!isStagingDatabase(bindings.rlsUrl, ref, RUNTIME_ROLE))
    throw new Error('staging-preview-rls-database-url-mismatch');
}

export function assertPulledPreviewBackend(env, bindings) {
  for (const key of FORBIDDEN_PREVIEW_KEYS) {
    if (env[key] || bindings[key]) throw new Error('staging-preview-backend-redis-refused');
  }
  assertPreviewBackend(env, {
    supabaseUrl: bindings.NEXT_PUBLIC_SUPABASE_URL,
    serviceUrl: bindings.SUPABASE_URL,
    productionRef: bindings.SUPABASE_PRODUCTION_PROJECT_REF,
    databaseUrl: bindings.DATABASE_URL,
    rlsUrl: bindings.DATABASE_URL_RLS,
  });
}

function parseEnv(contents) {
  const parsed = {};
  for (const rawLine of contents.split(/\r?\n/u)) {
    const line = rawLine.trim();
    const match = /^([A-Za-z_]\w*)=(.*)$/u.exec(line);
    if (!match || line.startsWith('#')) continue;
    let value = match[2].trim();
    const quoted = /^(['"])(.*)\1$/u.exec(value);
    if (quoted) value = quoted[2];
    parsed[match[1]] = value;
  }
  return parsed;
}

function readPulledEnvFile(value) {
  if (value === 'preview') {
    return {
      envPath: '.vercel/.env.preview.local',
      parsed: parseEnv(readFileSync('.vercel/.env.preview.local', 'utf8')),
    };
  }
  return {
    envPath: '.vercel/.env.production.local',
    parsed: parseEnv(readFileSync('.vercel/.env.production.local', 'utf8')),
  };
}

function hasValue(value) {
  return typeof value === 'string' && value.trim() !== '';
}

function validateMode(target, maybeProdArg, isStagingBootstrap) {
  if (process.env.VERCEL_PROJECT_ID === PREVIEW_PROJECT_ID && !isStagingBootstrap) {
    console.error('staging-preview-ordinary-cd-refused');
    process.exit(1);
  }

  if (!target || !['preview', 'production'].includes(target)) {
    console.error('Vercel env target must be preview or production.');
    process.exit(2);
  }

  if (maybeProdArg && (target !== 'production' || maybeProdArg !== '--prod')) {
    console.error('Only production builds may pass --prod.');
    process.exit(2);
  }
}

function loadPulledEnvironment(target) {
  try {
    return readPulledEnvFile(target);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      console.error(`Missing Vercel environment file for ${target}.`);
      process.exit(1);
    }
    throw error;
  }
}

function verifyBootstrapBindings(target, parsed) {
  try {
    const project = JSON.parse(readFileSync('.vercel/project.json', 'utf8'));
    if (
      target !== 'preview' ||
      project.projectId !== PREVIEW_PROJECT_ID ||
      project.orgId !== process.env.VERCEL_ORG_ID
    ) {
      throw new Error('unexpected preview project');
    }
    assertPulledPreviewBackend(process.env, parsed);
    for (const key of BACKEND_KEYS) {
      if (hasValue(process.env[key]) && process.env[key] !== parsed[key])
        throw new Error('unexpected inherited backend');
    }
  } catch {
    console.error('staging-preview-pulled-backend-refused');
    process.exit(1);
  }
}

function loadBuildBindings(parsed) {
  let loadedCount = 0;
  for (const [key, value] of Object.entries(parsed)) {
    if (!hasValue(process.env[key])) {
      process.env[key] = value;
      if (hasValue(value)) loadedCount += 1;
    }
  }

  const missingRequired = ['DATABASE_URL', 'DATABASE_URL_RLS'].filter(
    key => !hasValue(process.env[key])
  );

  if (missingRequired.length > 0) {
    console.error(`Missing required Vercel build env keys: ${missingRequired.join(', ')}`);
    process.exit(1);
  }
  return loadedCount;
}

function main(target, maybeProdArg) {
  const isStagingBootstrap = process.env.INTERDOMESTIK_STAGING_PREVIEW_BOOTSTRAP === 'true';
  validateMode(target, maybeProdArg, isStagingBootstrap);
  const { envPath, parsed } = loadPulledEnvironment(target);
  if (isStagingBootstrap) verifyBootstrapBindings(target, parsed);
  const loadedCount = loadBuildBindings(parsed);
  console.log(`Loaded ${loadedCount} Vercel env keys from ${envPath}.`);

  const buildArgs = ['--yes', 'vercel@latest', 'build'];
  if (target === 'production') buildArgs.push('--prod');
  const npxBin = join(dirname(process.execPath), process.platform === 'win32' ? 'npx.cmd' : 'npx');

  const child = spawn(npxBin, buildArgs, {
    stdio: 'inherit',
    shell: false,
  });

  child.on('exit', code => {
    process.exit(code ?? 1);
  });

  child.on('error', error => {
    console.error(`Failed to run Vercel build command: ${error.message}`);
    process.exit(1);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(...process.argv.slice(2));
}
