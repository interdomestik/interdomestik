import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PREVIEW_PROJECT_ID,
  canonicalDeploymentId,
  identifyPreview,
} from './vercel-staging-preview-provider.mjs';
import {
  boundedProviderText,
  checkCurrentMain,
  previewMode,
  protectedHealth,
  requireProtection,
  verifyRepeatInventory,
} from './vercel-staging-preview-bootstrap.mjs';
import { fetchVercelHealth } from './fetch-vercel-health.mjs';
import { readStagingDeploymentIdentity } from './staging-deployment-identity.mjs';
import { waitForVercelHealth } from './wait-for-vercel-health.mjs';
import {
  aliasStagingDeployment,
  CANONICAL_STAGING_ALIAS,
  canonicalAlias,
  delay,
  deploymentHost,
  isDeploymentHostname,
  positiveInt,
  readLiveStagingDeployment,
  requireFreshCdDispatch,
  requireValue,
  scopedUrl,
} from './vercel-staging-alias-provider.mjs';

export { aliasStagingDeployment, boundedProviderText, CANONICAL_STAGING_ALIAS };
export function validatePreimageReceipt(receipt, env = process.env) {
  if (
    receipt?.version !== 1 ||
    receipt.alias !== CANONICAL_STAGING_ALIAS ||
    !isDeploymentHostname(receipt.deploymentHostname) ||
    !/^[a-f0-9]{40}$/u.test(receipt.commitSha ?? '') ||
    !/^[1-9]\d*$/u.test(receipt.runId ?? '') ||
    receipt.runId !== env.GITHUB_RUN_ID ||
    !isDeploymentHostname(receipt.candidateHostname) ||
    !/^[a-f0-9]{40}$/u.test(receipt.candidateSha ?? '') ||
    receipt.candidateSha !== env.GITHUB_SHA ||
    !['assigning', 'moved'].includes(receipt.movement) ||
    receipt.aliasMoved !== (receipt.movement === 'moved')
  )
    throw new Error('invalid staging alias preimage receipt');
  return receipt;
}

export async function snapshotStagingAlias({
  env = process.env,
  fetchImpl = fetch,
  healthImpl = fetchVercelHealth,
  attestationImpl,
} = {}) {
  const { deploymentHostname, deploymentId, projectId } = await readLiveStagingDeployment(
    env,
    fetchImpl
  );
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
  const attempts = positiveInt(env.STAGING_ALIAS_CONFIRM_ATTEMPTS, 12);
  const retryMs = positiveInt(env.STAGING_ALIAS_RETRY_MS, 5_000);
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
  return await confirm(1);
}
export async function restoreStagingAlias({
  deploymentHostname,
  candidateHostname,
  commitSha,
  env = process.env,
  fetchImpl = fetch,
  aliasImpl = aliasStagingDeployment,
  healthImpl = waitForVercelHealth,
  confirmImpl = confirmStagingAliasTarget,
}) {
  requireFreshCdDispatch(env);
  const hostname = deploymentHost(deploymentHostname);
  const candidate = deploymentHost(candidateHostname);
  if (!/^[a-f0-9]{40}$/u.test(commitSha || '')) throw new Error('invalid preimage commit SHA');
  const alias = canonicalAlias(env.STAGING_ALIAS_DOMAIN);
  await healthImpl({ healthUrl: `https://${hostname}/api/health`, expectedCommitSha: commitSha });
  const beforeWrite = async () => {
    // The exposed interval starts with the live alias read and ends when the provider applies the restore.
    // If the read returns B and someone moves staging to C during the subsequent deployment lookup, the restore can still overwrite C with A.
    const live = await readLiveStagingDeployment(env, fetchImpl);
    if (live.deploymentHostname === hostname) return 'not-required';
    if (live.deploymentHostname !== candidate) return 'superseded';
  };
  const skipped = await aliasImpl(hostname, alias, env, fetchImpl, delay, beforeWrite);
  if (skipped) return skipped;
  await confirmImpl({ deploymentHostname: hostname, expectedCommitSha: commitSha, env });
  return 'restored';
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
export async function movePreview(receipt, restoring, env, { request = fetch, readGit } = {}) {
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
