import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PREVIEW_PROJECT_ID,
  canonicalDeploymentId,
  assertPreviewIdentity,
  identifyPreview,
} from './vercel-staging-preview-provider.mjs';
import {
  checkCurrentMain,
  previewMode,
  protectedHealth,
  requireProtection,
  verifyRepeatInventory,
} from './vercel-staging-preview-bootstrap.mjs';
import { fetchVercelHealth } from './fetch-vercel-health.mjs';
import { readStagingDeploymentIdentity } from './staging-deployment-identity.mjs';
import { waitForVercelHealth } from './wait-for-vercel-health.mjs';
export const CANONICAL_STAGING_ALIAS = 'staging.interdomestik.com';
const ALIAS_DEFAULTS = { teamSlug: 'ecohub', attempts: 4, confirmAttempts: 12, retryMs: 5_000 };
function requireValue(name, value) {
  const result = String(value || '').trim();
  if (!result) throw new Error(`${name} is required`);
  return result;
}
function deploymentHost(value) {
  const host = String(value || '').toLowerCase();
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u.test(host))
    throw new Error('preimage must be a valid Vercel deployment hostname');
  return host;
}
function canonicalAlias(value = CANONICAL_STAGING_ALIAS) {
  if (String(value).toLowerCase() !== CANONICAL_STAGING_ALIAS)
    throw new Error(`canonical staging alias must be ${CANONICAL_STAGING_ALIAS}`);
  return CANONICAL_STAGING_ALIAS;
}
function positiveInt(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
function scopedUrl(pathname, teamId) {
  const url = new URL(`https://api.vercel.com${pathname}`);
  url.searchParams.set('teamId', teamId);
  return url;
}
function assignmentUrl(hostname) {
  return new URL(
    `https://api.vercel.com/v2/deployments/${encodeURIComponent(hostname)}/aliases?slug=${ALIAS_DEFAULTS.teamSlug}`
  );
}
export function boundedProviderText(value) {
  return String(value || '')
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
export async function aliasStagingDeployment(
  deploymentHostname,
  aliasHostname,
  env = process.env,
  fetchImpl = fetch,
  waitImpl = delay
) {
  if (env.VERCEL_PROJECT_ID === PREVIEW_PROJECT_ID)
    throw new Error('staging-preview-ordinary-cd-refused');
  const token = requireValue('VERCEL_TOKEN', env.VERCEL_TOKEN);
  const attempts = positiveInt(env.STAGING_ALIAS_ATTEMPTS, ALIAS_DEFAULTS.attempts);
  const retryMs = positiveInt(env.STAGING_ALIAS_RETRY_MS, ALIAS_DEFAULTS.retryMs);
  async function assign(attempt) {
    const response = await fetchImpl(assignmentUrl(deploymentHostname), {
      method: 'POST',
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
  return assign(1);
}
export async function snapshotStagingAlias({
  env = process.env,
  fetchImpl = fetch,
  healthImpl = fetchVercelHealth,
  attestationImpl,
} = {}) {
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
  const commitSha = await readStagingDeploymentIdentity(deploymentHostname, attestationImpl);
  let healthCommit;
  let previousHealth;
  try {
    const body = await healthImpl({ healthUrl: `https://${deploymentHostname}/api/health` });
    const observedCommit = JSON.parse(body)?.build?.commitSha;
    if (!/^[a-f0-9]{40}$/u.test(observedCommit || '')) {
      throw new Error('Preimage health has no valid commit identity');
    }
    healthCommit = observedCommit;
    previousHealth = { status: 'healthy' };
  } catch (error) {
    previousHealth = { status: 'unavailable', error: boundedProviderText(error?.message) };
  }
  // Identity disagreement is never downgraded to an unavailable health observation.
  if (healthCommit !== undefined && healthCommit !== commitSha) {
    throw new Error('Preimage health and immutable release metadata commit mismatch');
  }
  const snapshot = { deploymentHostname, commitSha, previousHealth };
  return projectId === PREVIEW_PROJECT_ID ? { ...snapshot, deploymentId } : snapshot;
}
export async function confirmStagingAliasTarget({
  deploymentHostname,
  expectedCommitSha,
  expectedDeploymentId,
  env = process.env,
  snapshotImpl = snapshotStagingAlias,
  healthImpl = fetchVercelHealth,
  waitImpl = delay,
}) {
  const expectedHostname = deploymentHost(deploymentHostname);
  if (!/^[a-f0-9]{40}$/u.test(expectedCommitSha || '')) {
    throw new Error('expected staging commit must be a full lowercase SHA');
  }
  const attempts = positiveInt(env.STAGING_ALIAS_CONFIRM_ATTEMPTS, ALIAS_DEFAULTS.confirmAttempts);
  const retryMs = positiveInt(env.STAGING_ALIAS_RETRY_MS, ALIAS_DEFAULTS.retryMs);
  async function confirm(attempt) {
    let observed;
    let providerError;
    try {
      observed = await snapshotImpl({ env });
      if (
        (!expectedDeploymentId || observed.deploymentId === expectedDeploymentId) &&
        observed.deploymentHostname === expectedHostname &&
        observed.commitSha === expectedCommitSha
      ) {
        const direct = `https://${expectedHostname}/api/health`;
        const canonical = `https://${CANONICAL_STAGING_ALIAS}/api/health`;
        await healthImpl({ healthUrl: direct, expectedCommitSha });
        await healthImpl({ healthUrl: canonical, expectedCommitSha });
        return observed;
      }
    } catch (error) {
      observed = undefined;
      providerError = error;
    }
    if (attempt < attempts) {
      await waitImpl(retryMs);
      return confirm(attempt + 1);
    }
    if (observed) {
      throw new Error(
        'canonical staging alias provider mapping mismatch: ' +
          `expected ${expectedHostname} ${expectedCommitSha}, ` +
          `got ${observed.deploymentHostname} ${observed.commitSha}`
      );
    }
    throw new Error(
      `canonical staging alias provider confirmation failed: ${boundedProviderText(providerError?.message) || 'unknown'}`
    );
  }
  return confirm(1);
}
export async function restoreStagingAlias({
  deploymentHostname,
  commitSha,
  env = process.env,
  aliasImpl = aliasStagingDeployment,
  healthImpl = waitForVercelHealth,
}) {
  const hostname = deploymentHost(deploymentHostname);
  if (!/^[a-f0-9]{40}$/u.test(commitSha || '')) throw new Error('invalid preimage commit SHA');
  const alias = canonicalAlias(env.STAGING_ALIAS_DOMAIN);
  await healthImpl({ healthUrl: `https://${hostname}/api/health`, expectedCommitSha: commitSha });
  await aliasImpl(hostname, alias, env);
  await healthImpl({ healthUrl: `https://${alias}/api/health`, expectedCommitSha: commitSha });
}
export async function writeAliasReceipt(filePath, receipt) {
  const target = requireValue('receipt path', filePath);
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify({ version: 1, ...receipt })}\n`, { mode: 0o600 });
  await rename(temporary, target);
}

export async function prepareStagingAlias({
  baseUrl,
  hostname,
  expectedCommitSha,
  env = process.env,
  healthImpl = waitForVercelHealth,
  snapshotImpl = snapshotStagingAlias,
}) {
  const host = deploymentHost(hostname);
  if (baseUrl !== `https://${host}` || !/^[a-f0-9]{40}$/u.test(expectedCommitSha || '')) {
    throw new Error('Staging candidate must have an exact immutable URL and commit SHA');
  }
  // stdout is the GitHub output protocol in the deployment caller.
  await healthImpl({ healthUrl: `${baseUrl}/api/health`, expectedCommitSha, log: console.error });
  const preimage = await snapshotImpl({ env });
  await healthImpl({
    healthUrl: `https://${CANONICAL_STAGING_ALIAS}/api/health`,
    expectedCommitSha: preimage.commitSha,
    log: console.error,
  });
  return preimage;
}

const validMoveId = id => typeof id === 'string' && /^dpl_[A-Za-z0-9]+$/u.test(id);
// Never retry an ambiguous write. Reconciliation requires a fresh, exact provider mapping.
export async function movePreview(receipt, restoring, env, request = fetch, readGit) {
  const { source, candidate, teamId } = receipt;
  const [from, to] = restoring ? [candidate, source] : [source, candidate];
  const [fromId, toId] = [from?.id, to?.id];
  if (
    !validMoveId(fromId) ||
    !validMoveId(toId) ||
    previewMode(env) !== 'canonical' ||
    env.VERCEL_ORG_ID !== teamId ||
    env.VERCEL_PROJECT_ID !== PREVIEW_PROJECT_ID ||
    canonicalAlias(env.STAGING_ALIAS_DOMAIN) !== receipt.alias
  )
    throw new Error('staging-preview-move-refused');
  const bound = { ...env, PREVIEW_SOURCE_ID: fromId, PREVIEW_DEPLOYMENT_ID: toId };
  await verifyRepeatInventory(bound, request);
  await identifyPreview(from.host, { ...env, PREVIEW_DEPLOYMENT_ID: fromId }, request);
  await identifyPreview(to.host, bound, request);
  await protectedHealth(to.host, to.sha, env, request);
  if (restoring) await requireProtection(receipt.alias, request);
  else await protectedHealth(receipt.alias, from.sha, env, request);
  if (!restoring) checkCurrentMain(env, readGit);
  if ((await canonicalDeploymentId(env, request)) !== fromId)
    throw new Error('staging-preview-source-changed');
  const route = `/v2/deployments/${encodeURIComponent(toId)}/aliases`;
  const response = await request(scopedUrl(route, teamId), {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { authorization: `Bearer ${env.VERCEL_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ alias: receipt.alias, redirect: null }),
  });
  if (!response.ok) throw new Error('staging-preview-assignment-unconfirmed');
}
