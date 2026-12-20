import { pathToFileURL } from 'node:url';
import { assertPreviewPublicBackend } from './run-with-vercel-env-file.mjs';
import {
  identifyPreview,
  requireEmptyProtectedProject,
  verifyLegacyAlias,
} from './vercel-staging-preview-provider.mjs';

export const BOOTSTRAP_TARGET = 'staging-preview-bootstrap';
const SHA = /^[a-f0-9]{40}$/u;
const DIGEST = /^sha256:[a-f0-9]{64}$/u;

export function isPreviewBootstrap(env) {
  if (env.CD_TARGET !== BOOTSTRAP_TARGET) {
    if (env.CD_STAGING_PREVIEW_SHA) throw new Error('staging-preview-mode-required');
    return false;
  }
  if (
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_REPOSITORY !== 'interdomestik/interdomestik' ||
    env.GITHUB_RUN_ATTEMPT !== '1' ||
    !SHA.test(env.CD_STAGING_PREVIEW_SHA ?? '') ||
    env.CD_STAGING_PREVIEW_SHA !== env.GITHUB_SHA
  )
    throw new Error('staging-preview-dispatch-refused');
  return true;
}

export async function verifyPreviewHealth(candidate, env, request = fetch) {
  const { id, host } = await identifyPreview(candidate, env, request);
  const url = new URL('https://vercel.app/api/health');
  url.hostname = host;
  const init = { redirect: 'manual', signal: AbortSignal.timeout(10_000) };
  const anonymous = await request(url, init);
  const ssoRedirect =
    anonymous.status === 302 &&
    (anonymous.headers.get('location') ?? '').startsWith('https://vercel.com/sso-api');
  if (![401, 403].includes(anonymous.status) && !ssoRedirect)
    throw new Error('staging-preview-unprotected');
  const response = await request(url, {
    ...init,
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
  if (
    health?.status !== 'healthy' ||
    !SHA.test(env.GITHUB_SHA ?? '') ||
    health.build?.commitSha !== env.GITHUB_SHA
  )
    throw new Error('staging-preview-health-identity-mismatch');
  await verifyLegacyAlias(env, request);
  return {
    runId: env.GITHUB_RUN_ID,
    deploymentId: id,
    hostname: host,
    readyState: 'READY',
    health: 'healthy',
    anonymousStatus: anonymous.status,
    legacyCanonicalAlias: 'unchanged',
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

async function main(command, host) {
  const env = process.env;
  if (command === 'mode') {
    console.log(`bootstrap=${isPreviewBootstrap(env)}`);
    return;
  }
  if (['preflight-build', 'preflight-pull', 'preflight-deploy'].includes(command)) {
    if (command === 'preflight-build') {
      if (env.CD_BOOTSTRAP !== 'true') return;
      assertPreviewPublicBackend(env, env.NEXT_PUBLIC_SUPABASE_URL);
    }
    const revision = await requireEmptyProtectedProject(env);
    if (command === 'preflight-deploy' && env.PREVIEW_BACKEND_REVISION !== revision)
      throw new Error('staging-preview-backend-revision-changed');
    if (command === 'preflight-pull') console.log(`backend_revision=${revision}`);
    else console.log('staging-project=match protected-preview=true existing-deployments=0');
    return;
  }
  if (command === 'identify') {
    await identifyPreview(host, env);
    return;
  }
  if (command === 'report') {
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
