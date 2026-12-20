import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

import { fetchVercelAttestation } from './fetch-vercel-attestation.mjs';
import { readStagingDeploymentIdentity } from './staging-deployment-identity.mjs';
import { PREVIEW_PROJECT_ID, identifyPreview } from './vercel-staging-preview-provider.mjs';
import {
  assertPreviewAttestation,
  checkCurrentMain,
  previewMode,
  protectedHealth,
  verifyRepeatInventory,
} from './vercel-staging-preview-bootstrap.mjs';
import * as state from './vercel-staging-alias-state.mjs';

export const aliasStagingDeployment = state.aliasStagingDeployment;
export function cleanHostname(value) {
  const text = String(value || '').replace(/^https?:\/\//u, '');
  return text.split(/[/:]/u)[0].toLowerCase();
}
export function requireHostname(label, value) {
  const hostname = cleanHostname(value);
  const valid =
    hostname.length <= 253 &&
    hostname.split('.').every(part => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(part));
  if (!valid) throw new Error(`${label} must be a valid hostname`);
  return hostname;
}

export async function resolveGateUrl(
  baseUrl,
  hostname,
  env = process.env,
  assign = aliasStagingDeployment
) {
  if (env.DEPLOY_ENVIRONMENT !== 'staging' || env.DEPLOY_PRODUCTION === 'true') {
    return { gateBaseUrl: baseUrl, gateHostname: hostname };
  }
  const requested = env.STAGING_ALIAS_DOMAIN || state.CANONICAL_STAGING_ALIAS;
  const alias = requireHostname('STAGING_ALIAS_DOMAIN', requested);
  if (alias !== state.CANONICAL_STAGING_ALIAS) {
    throw new Error(`STAGING_ALIAS_DOMAIN must be ${state.CANONICAL_STAGING_ALIAS}`);
  }
  await assign(hostname, alias, env);
  return { gateBaseUrl: `https://${alias}`, gateHostname: alias };
}

function receiptPath(name) {
  const result = process.env[name]?.trim();
  if (!result) throw new Error(`${name} is required`);
  return result;
}

export function validatePreimageReceipt(value) {
  const hostname = requireHostname('preimage deployment hostname', value?.deploymentHostname);
  const receipt = { ...value, deploymentHostname: hostname };
  if (
    receipt.version !== 1 ||
    receipt.alias !== state.CANONICAL_STAGING_ALIAS ||
    value?.deploymentHostname !== hostname ||
    !receipt.deploymentHostname.endsWith('.vercel.app') ||
    !/^[a-f0-9]{40}$/u.test(receipt.commitSha || '') ||
    typeof receipt.aliasMoved !== 'boolean'
  )
    throw new Error('invalid staging alias preimage receipt');
  return receipt;
}

function validEndpoint(endpoint) {
  return (
    /^dpl_[a-zA-Z0-9]+$/u.test(endpoint?.id ?? '') &&
    /^[a-z0-9][a-z0-9-]{0,61}[a-z0-9]\.vercel\.app$/u.test(endpoint?.host ?? '') &&
    /^[a-f0-9]{40}$/u.test(endpoint?.sha ?? '')
  );
}

export function validatePreviewReceipt(receipt, env) {
  const { source, candidate } = receipt;
  if (
    previewMode(env) !== 'canonical' ||
    receipt.version !== 2 ||
    receipt.runId !== env.GITHUB_RUN_ID ||
    receipt.alias !== state.CANONICAL_STAGING_ALIAS ||
    receipt.projectId !== PREVIEW_PROJECT_ID ||
    !/^team_[a-zA-Z0-9]+$/u.test(receipt.teamId ?? '') ||
    !validEndpoint(source) ||
    !validEndpoint(candidate) ||
    source.id === candidate.id ||
    source.host === candidate.host ||
    candidate.sha !== env.GITHUB_SHA ||
    source.id !== env.PREVIEW_SOURCE_ID ||
    candidate.id !== env.PREVIEW_DEPLOYMENT_ID ||
    candidate.host !== env.PREVIEW_HOST ||
    receipt.backendRevision !== env.PREVIEW_BACKEND_REVISION ||
    !/^[a-f0-9]{64}$/u.test(receipt.backendRevision ?? '') ||
    !['assigning', 'moved'].includes(receipt.movement)
  )
    throw new Error('staging-preview-invalid-receipt');
  return receipt;
}

async function confirmPreview(receipt, target, env) {
  await state.confirmStagingAliasTarget({
    deploymentHostname: target.host,
    expectedDeploymentId: target.id,
    expectedCommitSha: target.sha,
    env,
  });
  await verifyRepeatInventory({ ...env, PREVIEW_SOURCE_ID: target.id });
  await protectedHealth(receipt.alias, target.sha, env);
}

async function promote() {
  const env = process.env;
  if (previewMode(env) !== 'canonical') throw new Error('staging-preview-promotion-refused');
  const { id, host } = await identifyPreview(env.PREVIEW_HOST, env);
  const baseUrl = `https://${host}`;
  const metadata = await fetchVercelAttestation({
    metadataUrl: baseUrl + '/.well-known/interdomestik-release-attestation.json',
    expectedHost: host,
    maxRedirects: 0,
  });
  assertPreviewAttestation(JSON.parse(metadata), env);
  await verifyRepeatInventory(env);
  const old = await state.prepareStagingAlias({
    baseUrl,
    hostname: host,
    expectedCommitSha: env.GITHUB_SHA,
  });
  if (old.previousHealth.status !== 'healthy') throw new Error('staging-preview-unhealthy-source');
  await protectedHealth(old.deploymentHostname, old.commitSha, env);
  const receipt = validatePreviewReceipt(
    {
      version: 2,
      runId: env.GITHUB_RUN_ID,
      alias: state.CANONICAL_STAGING_ALIAS,
      teamId: env.VERCEL_ORG_ID,
      projectId: env.VERCEL_PROJECT_ID,
      backendRevision: env.PREVIEW_BACKEND_REVISION,
      source: { id: old.deploymentId, host: old.deploymentHostname, sha: old.commitSha },
      candidate: { id, host, sha: env.GITHUB_SHA },
      movement: 'assigning',
    },
    env
  );
  checkCurrentMain(env);
  const file = receiptPath('STAGING_PREIMAGE_RECEIPT_PATH');
  await state.writeAliasReceipt(file, receipt);
  await state.movePreview(receipt, false, env);
  await confirmPreview(receipt, receipt.candidate, env);
  await state.writeAliasReceipt(file, { ...receipt, movement: 'moved' });
  console.log(`hostname=${host}\nbase_url=${baseUrl}\nalias_moved=true`);
  console.log(`gate_hostname=${receipt.alias}\ngate_base_url=https://${receipt.alias}`);
}

async function restorePreview(receipt) {
  const env = process.env;
  const { source } = receipt;
  await identifyPreview(source.host, { ...env, PREVIEW_DEPLOYMENT_ID: source.id });
  if ((await readStagingDeploymentIdentity(source.host)) !== source.sha)
    throw new Error('staging-preview-restore-identity-refused');
  await state.movePreview(receipt, true, env);
  await confirmPreview(receipt, source, env);
}

async function readPreimage() {
  const source = await readFile(receiptPath('STAGING_PREIMAGE_RECEIPT_PATH'), 'utf8');
  const receipt = JSON.parse(source);
  if (process.env.CD_STAGING_PREVIEW_MODE === 'canonical' || receipt?.version === 2)
    return validatePreviewReceipt(receipt, process.env);
  return validatePreimageReceipt(receipt);
}
function safeFailure(error) {
  if (process.env.CD_STAGING_PREVIEW_MODE !== 'canonical')
    return state.boundedProviderText(error?.message);
  return /^staging-preview-[a-z-]+$/u.test(error?.message)
    ? error.message
    : 'staging-preview-reconciliation-required';
}
async function writeRollback(receipt, outcome, error) {
  await state.writeAliasReceipt(receiptPath('STAGING_ROLLBACK_RECEIPT_PATH'), {
    ...receipt,
    outcome,
    ...(error ? { error: safeFailure(error) } : {}),
  });
}

export async function guardRollback() {
  let receipt = { alias: state.CANONICAL_STAGING_ALIAS };
  try {
    receipt = await readPreimage();
    // A pending receipt authorizes reconciliation only. The provider must still point at the candidate.
    const reconcile = receipt.version === 2 || receipt.aliasMoved;
    if (!reconcile) await writeRollback(receipt, 'not-required');
    process.stdout.write(`should_restore=${reconcile}\n`);
    return reconcile;
  } catch (error) {
    if (
      error?.code === 'ENOENT' &&
      process.env.CD_STAGING_PREVIEW_MODE !== 'canonical' &&
      process.env.STAGING_ALIAS_MOVED_SIGNAL !== 'true'
    ) {
      await writeRollback(receipt, 'not-required');
      process.stdout.write('should_restore=false\n');
      return false;
    }
    const failure =
      error?.code === 'ENOENT'
        ? new Error('confirmed alias movement has no usable staging preimage receipt')
        : error;
    await writeRollback(receipt, 'failed', failure);
    throw failure;
  }
}

async function restore() {
  let receipt = { alias: state.CANONICAL_STAGING_ALIAS };
  try {
    receipt = await readPreimage();
    if (receipt.version === 2) {
      await restorePreview(receipt);
      receipt.movement = 'restored';
    } else {
      if (!receipt.aliasMoved) throw new Error('staging alias movement was not confirmed');
      await state.restoreStagingAlias(receipt);
    }
    await writeRollback(receipt, 'restored');
  } catch (error) {
    await writeRollback(receipt, 'failed', error);
    throw error;
  }
}

async function deploy() {
  const baseUrl = process.argv[2];
  const hostname = requireHostname('deployment hostname', process.argv[3]);
  if (!baseUrl?.startsWith('https://')) throw new Error('base URL must use https');
  let receipt;
  let aliasImpl = aliasStagingDeployment;
  if (process.env.DEPLOY_ENVIRONMENT === 'staging' && process.env.DEPLOY_PRODUCTION !== 'true') {
    const expectedCommitSha = process.env.COMMIT_SHA;
    if (!/^[a-f0-9]{40}$/u.test(expectedCommitSha || '')) {
      throw new Error('COMMIT_SHA must be a full lowercase SHA');
    }
    const preimage = await state.prepareStagingAlias({ baseUrl, hostname, expectedCommitSha });
    const target = receiptPath('STAGING_PREIMAGE_RECEIPT_PATH');
    receipt = { alias: state.CANONICAL_STAGING_ALIAS, ...preimage, aliasMoved: false };
    await state.writeAliasReceipt(target, receipt);
    console.error(`Staging alias preimage: ${preimage.deploymentHostname} ${preimage.commitSha}`);
    aliasImpl = async (...args) => {
      await aliasStagingDeployment(...args);
      receipt = { ...receipt, aliasMoved: true };
      await state.writeAliasReceipt(target, receipt);
      const assigned = await state.confirmStagingAliasTarget({
        deploymentHostname: args[0],
        expectedCommitSha,
        env: args[2],
      });
      receipt = {
        ...receipt,
        assignedDeploymentHostname: assigned.deploymentHostname,
        assignedCommitSha: assigned.commitSha,
      };
      await state.writeAliasReceipt(target, receipt);
    };
  }
  const gate = await resolveGateUrl(baseUrl, hostname, process.env, aliasImpl);
  let output = `gate_base_url=${gate.gateBaseUrl}\ngate_hostname=${gate.gateHostname}\n`;
  if (receipt) {
    output += `previous_deployment_hostname=${receipt.deploymentHostname}\n`;
    output += `previous_commit_sha=${receipt.commitSha}\nalias_moved=true\n`;
  }
  process.stdout.write(output);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const requestedCommand = process.argv[2];
  let command = deploy;
  if (requestedCommand === 'promote') command = promote;
  else if (requestedCommand === 'guard') command = guardRollback;
  else if (requestedCommand === 'restore') command = restore;
  await command().catch(error => {
    console.error(process.env.CD_STAGING_PREVIEW_MODE === 'canonical' ? safeFailure(error) : error);
    process.exitCode = 1;
  });
}
