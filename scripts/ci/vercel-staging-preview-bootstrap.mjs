import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { assertPreviewPublicBackend, PREVIEW_PROJECT_ID } from './run-with-vercel-env-file.mjs';
import {
  identifyPreview,
  inspectRepeatProject,
  requireEmptyProtectedProject,
  verifyLegacyAlias,
} from './vercel-staging-preview-provider.mjs';

export const BOOTSTRAP_TARGET = 'staging-preview-bootstrap';
const SHA = /^[a-f0-9]{40}$/u;
const DIGEST = /^sha256:[a-f0-9]{64}$/u;

const CALLER = 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main';

export function boundedProviderText(value) {
  return String(value || '')
    .replaceAll(/[\r\n]/gu, ' ')
    .replace(
      /x-vercel-protection-bypass(?:["']?\s*[:=]\s*["']?|\s+)[^"',\s}]+/giu,
      'x-vercel-protection-bypass=[redacted]'
    )
    .replace(
      /(token|secret|password|key)(?:["']?\s*[:=]\s*["']?|\s+)[^"',\s}]+/giu,
      '$1=[redacted]'
    )
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 180);
}

export function previewMode(env) {
  const mode = env.CD_STAGING_PREVIEW_MODE;
  const repeat = mode && mode !== 'none';
  if (repeat && (env.CD_TARGET !== 'staging' || !['candidate-only', 'canonical'].includes(mode)))
    throw new Error('staging-preview-mode-required');
  if (!repeat && env.CD_TARGET !== BOOTSTRAP_TARGET) {
    if (env.CD_STAGING_PREVIEW_SHA) throw new Error('staging-preview-mode-required');
    return null;
  }
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_REPOSITORY !== 'interdomestik/interdomestik' ||
    env.GITHUB_RUN_ATTEMPT !== '1' ||
    env.CD_PREPARATION_SHA ||
    (repeat &&
      (env.GITHUB_WORKFLOW_REF !== CALLER ||
        env.GITHUB_WORKFLOW_SHA !== env.GITHUB_SHA ||
        env.GITHUB_SERVER_URL !== 'https://github.com' ||
        !/^[1-9]\d*$/u.test(env.GITHUB_RUN_ID ?? ''))) ||
    !SHA.test(env.CD_STAGING_PREVIEW_SHA ?? '') ||
    env.CD_STAGING_PREVIEW_SHA !== env.GITHUB_SHA
  )
    throw new Error('staging-preview-dispatch-refused');
  return repeat ? mode : 'bootstrap';
}

export function isPreviewBootstrap(env) {
  return previewMode(env) === 'bootstrap';
}

export function assertPreviewBuild(env, target) {
  const mode = previewMode(env);
  if (
    env.VERCEL_PROJECT_ID !== PREVIEW_PROJECT_ID ||
    target !== 'preview' ||
    !/^team_[a-zA-Z0-9]+$/u.test(env.VERCEL_ORG_ID ?? '') ||
    env.RELEASE_PREPARATION_BUILD
  )
    throw new Error('staging-preview-build-refused');

  // Standalone bootstrap builds have no dispatch. The launcher still verifies pulled bindings.
  const dispatchKey =
    /^(?:CI$|GITHUB_|CD_|PREVIEW_|COMMIT_SHA$|ATTESTED_IMAGE_DIGEST$|ENABLE_VERCEL_DEPLOYMENTS$)/u;
  if (
    !mode &&
    env.INTERDOMESTIK_STAGING_PREVIEW_BOOTSTRAP === 'true' &&
    env.INTERDOMESTIK_STAGING_PREVIEW_REPEAT === undefined &&
    env.INTERDOMESTIK_DEPLOY_ENV === undefined &&
    !Object.keys(env).some(key => dispatchKey.test(key))
  )
    return;

  if (
    !mode ||
    env.INTERDOMESTIK_DEPLOY_ENV !== 'staging' ||
    env.CD_CALLER_WORKFLOW_REF !== CALLER ||
    env.COMMIT_SHA !== env.GITHUB_SHA ||
    env.ENABLE_VERCEL_DEPLOYMENTS !== '1' ||
    !DIGEST.test(env.ATTESTED_IMAGE_DIGEST ?? '') ||
    (mode === 'bootstrap') !== (env.INTERDOMESTIK_STAGING_PREVIEW_BOOTSTRAP === 'true') ||
    (mode !== 'bootstrap') !== (env.INTERDOMESTIK_STAGING_PREVIEW_REPEAT === 'true') ||
    (mode !== 'bootstrap' &&
      (!/^[a-f0-9]{64}$/u.test(env.PREVIEW_BACKEND_REVISION ?? '') ||
        !/^dpl_[a-zA-Z0-9]+$/u.test(env.PREVIEW_SOURCE_ID ?? '')))
  )
    throw new Error('staging-preview-build-refused');
}

function git(...args) {
  return execFileSync('/usr/bin/git', args, {
    encoding: 'utf8',
    timeout: 15_000,
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

export function checkCurrentMain(env, read = git) {
  if (
    read('rev-parse', '--verify', 'HEAD') !== env.GITHUB_SHA ||
    read(
      'ls-remote',
      '--exit-code',
      'https://github.com/interdomestik/interdomestik.git',
      'refs/heads/main'
    ) !== `${env.GITHUB_SHA}\trefs/heads/main`
  )
    throw new Error('staging-preview-stale-main');
}

export async function verifyRepeatInventory(env, request = fetch) {
  const result = await inspectRepeatProject(env, request);
  if (result.revision !== env.PREVIEW_BACKEND_REVISION)
    throw new Error('staging-preview-backend-revision-changed');
  if (result.sourceId !== env.PREVIEW_SOURCE_ID) throw new Error('staging-preview-source-changed');
  if (env.PREVIEW_DEPLOYMENT_ID && !result.previews.has(env.PREVIEW_DEPLOYMENT_ID))
    throw new Error('staging-preview-candidate-missing');
  return result;
}

export async function requireProtection(host, request = fetch) {
  if (
    host !== 'staging.interdomestik.com' &&
    !/^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.vercel\.app$/u.test(host)
  )
    throw new Error('staging-preview-health-host-refused');
  const url = new URL('https://vercel.app/api/health');
  url.hostname = host;
  const init = { redirect: 'manual', signal: AbortSignal.timeout(10_000) };
  const anonymous = await request(url, init);
  const ssoRedirect =
    anonymous.status === 302 &&
    /^https:\/\/vercel\.com\/sso-api(?:[/?]|$)/u.exec(anonymous.headers.get('location') ?? '');
  if (![401, 403].includes(anonymous.status) && !ssoRedirect)
    throw new Error('staging-preview-unprotected');
  return { url, anonymousStatus: anonymous.status };
}

export async function protectedHealth(host, sha, env, request = fetch) {
  const { url, anonymousStatus } = await requireProtection(host, request);
  const response = await request(url, {
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
    headers: { 'x-vercel-protection-bypass': env.VERCEL_AUTOMATION_BYPASS_SECRET },
  });
  if (response.status !== 200) throw new Error('staging-preview-health-failed');
  let health;
  try {
    health = await response.json();
  } catch {
    throw new Error('staging-preview-health-invalid');
  }
  if (health?.status !== 'healthy' || !SHA.test(sha ?? '') || health.build?.commitSha !== sha)
    throw new Error('staging-preview-health-identity-mismatch');
  return anonymousStatus;
}

export async function verifyPreviewHealth(candidate, env, request = fetch) {
  const { id, host } = await identifyPreview(candidate, env, request);
  const anonymousStatus = await protectedHealth(host, env.GITHUB_SHA, env, request);
  const mode = previewMode(env);
  if (mode === 'canonical' || mode === 'candidate-only') {
    if (id !== env.PREVIEW_DEPLOYMENT_ID || id === env.PREVIEW_SOURCE_ID)
      throw new Error('staging-preview-deployment-identity-refused');
    await verifyRepeatInventory(env, request);
  } else await verifyLegacyAlias(env, request);
  return {
    runId: env.GITHUB_RUN_ID,
    deploymentId: id,
    hostname: host,
    readyState: 'READY',
    health: 'healthy',
    anonymousStatus,
    ...(mode === 'canonical'
      ? { canonicalSourceId: env.PREVIEW_SOURCE_ID }
      : { legacyCanonicalAlias: 'unchanged' }),
    sha: env.GITHUB_SHA,
  };
}

export function assertPreviewAttestation(value, env) {
  if (
    value?.environment !== 'staging' ||
    !SHA.test(env.GITHUB_SHA ?? '') ||
    !DIGEST.test(env.ATTESTED_IMAGE_DIGEST ?? '') ||
    !DIGEST.test(env.VERCEL_OUTPUT_DIGEST ?? '') ||
    value.commitSha !== env.GITHUB_SHA ||
    value.sourceImageDigest !== env.ATTESTED_IMAGE_DIGEST ||
    value.vercelOutputDigest !== env.VERCEL_OUTPUT_DIGEST
  )
    throw new Error('staging-preview-browser-attestation-mismatch');
}

function bootstrapOutput(command, env, revision) {
  if (command === 'preflight-build') return;
  if (command === 'preflight-deploy' && env.PREVIEW_BACKEND_REVISION !== revision)
    throw new Error('staging-preview-backend-revision-changed');
  if (command === 'preflight-pull') return `backend_revision=${boundedProviderText(revision)}`;
  return 'staging-project=match protected-preview=true existing-deployments=0';
}

async function preflight(command, mode, env) {
  if (command === 'preflight-build') {
    if (!mode && env.CD_BOOTSTRAP !== 'true') return;
    assertPreviewPublicBackend(env, env.NEXT_PUBLIC_SUPABASE_URL);
  }
  if (!mode) throw new Error('staging-preview-mode-required');
  if (mode !== 'bootstrap') {
    if (command === 'preflight-build') {
      const { revision, sourceId } = await inspectRepeatProject(env);
      console.log(`backend_revision=${boundedProviderText(revision)}`);
      console.log(`source_id=${boundedProviderText(sourceId)}`);
    } else {
      const { revision } = await verifyRepeatInventory(env);
      if (command === 'preflight-pull')
        console.log(`backend_revision=${boundedProviderText(revision)}`);
    }
    checkCurrentMain(env);
    return;
  }
  const revision = await requireEmptyProtectedProject(env);
  const output = bootstrapOutput(command, env, revision);
  if (output !== undefined) console.log(output);
}

async function main(command, host) {
  const env = process.env;
  const mode = previewMode(env);
  if (command === 'mode') {
    if (mode && mode !== 'bootstrap') console.log(`repeat=${mode}`);
    console.log(`bootstrap=${mode === 'bootstrap'}`);
    return;
  }
  if (['preflight-build', 'preflight-pull', 'preflight-deploy'].includes(command))
    return preflight(command, mode, env);
  if (command === 'identify') {
    const { id } = await identifyPreview(host, env);
    console.log(`deployment_id=${boundedProviderText(id)}`);
    return;
  }
  if (command === 'report') {
    if (mode !== 'bootstrap') checkCurrentMain(env);
    console.log(JSON.stringify(await verifyPreviewHealth(host, env)));
    return;
  }
  throw new Error('staging-preview-unknown-command');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(...process.argv.slice(2)).catch(error => {
    const reason = /^staging-preview-[a-z-]+$/u.test(error?.message)
      ? error.message
      : 'staging-preview-request-failed';
    console.error(reason);
    process.exitCode = 1;
  });
}
