import { PREVIEW_PROJECT_ID, assertPreviewIdentity } from './vercel-staging-preview-provider.mjs';
import { boundedProviderText } from './vercel-staging-preview-bootstrap.mjs';

export const CANONICAL_STAGING_ALIAS = 'staging.interdomestik.com';
const ALIAS_DEFAULTS = { teamSlug: 'ecohub', attempts: 4, retryMs: 5_000 };
export function requireValue(name, value) {
  const result = String(value || '').trim();
  if (!result) throw new Error(`${name} is required`);
  return result;
}
export const isDeploymentHostname = value =>
  typeof value === 'string' && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u.test(value);
export function deploymentHost(value) {
  const host = String(value || '').toLowerCase();
  if (!isDeploymentHostname(host))
    throw new Error('preimage must be a valid Vercel deployment hostname');
  return host;
}
export function canonicalAlias(value = CANONICAL_STAGING_ALIAS) {
  if (String(value).toLowerCase() !== CANONICAL_STAGING_ALIAS)
    throw new Error(`canonical staging alias must be ${CANONICAL_STAGING_ALIAS}`);
  return CANONICAL_STAGING_ALIAS;
}
export function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
export function scopedUrl(pathname, teamId) {
  const url = new URL(`https://api.vercel.com${pathname}`);
  url.searchParams.set('teamId', teamId);
  return url;
}
function assignmentUrl(hostname) {
  return new URL(
    `https://api.vercel.com/v2/deployments/${encodeURIComponent(hostname)}/aliases?slug=${ALIAS_DEFAULTS.teamSlug}`
  );
}
async function providerJson(response, label) {
  const body = await response.text();
  if (!response.ok)
    throw new Error(`${label} failed (${response.status}): ${boundedProviderText(body)}`);
  try {
    const parsed = JSON.parse(body);
    if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object')
      throw new Error('Provider response must be a JSON object');
    return parsed;
  } catch {
    throw new Error(`${label} returned an invalid response`);
  }
}
export function requireFreshCdDispatch(env) {
  if (env.GITHUB_RUN_ATTEMPT !== '1') throw new Error('Fresh CD dispatch required');
}
export async function aliasStagingDeployment(
  deploymentHostname,
  aliasHostname,
  env = process.env,
  fetchImpl = fetch,
  waitImpl = delay,
  beforeWrite = null
) {
  if (env.VERCEL_PROJECT_ID === PREVIEW_PROJECT_ID)
    throw new Error('staging-preview-ordinary-cd-refused');
  const token = requireValue('VERCEL_TOKEN', env.VERCEL_TOKEN);
  const attempts = positiveInt(env.STAGING_ALIAS_ATTEMPTS, ALIAS_DEFAULTS.attempts);
  const retryMs = positiveInt(env.STAGING_ALIAS_RETRY_MS, ALIAS_DEFAULTS.retryMs);
  async function assign(attempt) {
    requireFreshCdDispatch(env);
    if (beforeWrite) {
      const skipped = await beforeWrite();
      if (skipped) return skipped;
    }
    requireFreshCdDispatch(env);
    const response = await fetchImpl(assignmentUrl(deploymentHostname), {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ alias: aliasHostname, redirect: null }),
    });
    if (response.ok) return;
    const body = await response.text();
    if (response.status === 409 && /already assigned/iu.test(body)) return;
    const transient =
      response.status === 400 &&
      /(cert .*not ready|deployment .*not ready|not READY|can not be aliased)/iu.test(body);
    if (attempt < attempts && transient) {
      await waitImpl(retryMs);
      return assign(attempt + 1);
    }
    throw new Error(
      `Failed to assign canonical staging alias: ${response.status} ${boundedProviderText(body)}`
    );
  }
  return await assign(1);
}
export async function readLiveStagingDeployment(env, fetchImpl) {
  const alias = canonicalAlias(env.STAGING_ALIAS_DOMAIN);
  const token = requireValue('VERCEL_TOKEN', env.VERCEL_TOKEN);
  const teamId = requireValue('VERCEL_ORG_ID', env.VERCEL_ORG_ID);
  const projectId = requireValue('VERCEL_PROJECT_ID', env.VERCEL_PROJECT_ID);
  const headers = { authorization: `Bearer ${token}` };
  const init = { headers, redirect: 'error', signal: AbortSignal.timeout(10_000) };
  const lookup = async (route, label) =>
    providerJson(await fetchImpl(scopedUrl(route, teamId), init), label);
  const aliasState = await lookup(`/v4/aliases/${alias}`, 'Vercel alias lookup');
  if (aliasState.alias !== alias) throw new Error('canonical staging alias missing');
  if (aliasState.redirect != null || aliasState.deletedAt != null)
    throw new Error('canonical staging alias must not redirect');
  const deploymentId = requireValue('Vercel alias deploymentId', aliasState.deploymentId);
  if (aliasState.projectId !== projectId)
    throw new Error('Vercel alias project ownership mismatch');
  const route = `/v13/deployments/${encodeURIComponent(deploymentId)}`;
  const deployment = await lookup(route, 'Vercel deployment lookup');
  const deploymentHostname = deploymentHost(deployment.url);
  if (projectId === PREVIEW_PROJECT_ID)
    assertPreviewIdentity(deployment, deploymentHostname, {
      ...env,
      PREVIEW_DEPLOYMENT_ID: deploymentId,
    });
  else if (
    deployment.id !== deploymentId ||
    deployment.projectId !== projectId ||
    (deployment.teamId || deployment.team?.id) !== teamId
  )
    throw new Error('Vercel deployment project/team ownership mismatch');
  return { deploymentHostname, deploymentId, projectId };
}
