import { createHash } from 'node:crypto';

import {
  BACKEND_KEYS,
  FORBIDDEN_PREVIEW_KEYS,
  LEGACY_PROJECT,
  PREVIEW_PROJECT_ID,
} from './run-with-vercel-env-file.mjs';

export { BACKEND_KEYS, PREVIEW_PROJECT_ID };
const PREVIEW_PROJECT = 'interdomestik-staging';
const DEFAULT_DOMAIN = `${PREVIEW_PROJECT}.vercel.app`;
const LEGACY_ALIAS = 'staging.interdomestik.com';
const LEGACY_DEPLOYMENT = 'dpl_67ZyZ59NGLqWL8WsoMoYhcgxtYGb';
const PREVIEW_PROTECTION = new Set([
  'preview',
  'all',
  'prod_deployment_urls_and_all_previews',
  'all_except_custom_domains',
]);

export function requirePreviewConfiguration(env) {
  if (env.VERCEL_PROJECT_ID !== PREVIEW_PROJECT_ID)
    throw new Error('staging-preview-project-mismatch');
  if (!/^team_[a-zA-Z0-9]+$/u.test(env.VERCEL_ORG_ID ?? '') || !env.VERCEL_TOKEN?.trim())
    throw new Error('staging-preview-provider-configuration-missing');
  if (!env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim())
    throw new Error('staging-preview-bypass-missing');
  return { teamId: env.VERCEL_ORG_ID, token: env.VERCEL_TOKEN };
}

function providerReader(env, request) {
  const { teamId, token } = requirePreviewConfiguration(env);
  return async (path, query = {}) => {
    const url = new URL('https://api.vercel.com');
    url.pathname = path;
    url.search = new URLSearchParams({ ...query, teamId });
    try {
      const response = await request(url, {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.timeout(10_000),
      });
      if (response.status !== 200) throw new Error('staging-preview-provider-status-refused');
      const document = await response.json();
      if (!document || typeof document !== 'object' || Array.isArray(document))
        throw new Error('staging-preview-provider-document-refused');
      return document;
    } catch {
      throw new Error('staging-preview-provider-read-refused');
    }
  };
}

function inventoryKey(field, item, seen, invalid) {
  let key;
  if (field === 'aliases') key = item?.alias;
  else if (field === 'domains') key = item?.name;
  else key = item?.uid ?? item?.id;
  if (typeof key !== 'string' || !key || seen.has(key)) throw invalid;
  return key;
}

// Vercel returns a decreasing millisecond cursor. Never infer completeness from page length.
function nextInventoryCursor(doc, field, length, until, invalid) {
  if (field === 'envs' && !Object.hasOwn(doc, 'pagination') && !until) return null;
  const { count, next } = doc.pagination ?? {};
  if (count !== length || (until && !count)) throw invalid;
  if (next === null) return null;
  if (!count || !Number.isSafeInteger(next) || next <= 0 || next >= until) throw invalid;
  return next;
}

async function inventory(read, path, field, query = {}) {
  const rows = [];
  const seen = new Set();
  const invalid = new Error(`staging-preview-invalid-${field}-inventory`);
  let until;
  for (let page = 0; page < 100; page++) {
    const doc = await read(path, until ? { ...query, until } : query);
    const items = doc[field];
    if (!Array.isArray(items)) throw invalid;
    for (const item of items) {
      if (field !== 'envs') seen.add(inventoryKey(field, item, seen, invalid));
      rows.push(item);
    }
    until = nextInventoryCursor(doc, field, items.length, until, invalid);
    if (until === null) return rows;
  }
  throw invalid;
}

function readPreviewBackendRevision(envs) {
  const keys = [...BACKEND_KEYS, 'SUPABASE_URL'];
  const entries = envs.flatMap(item => {
    if (typeof item?.key !== 'string' || !item.key)
      throw new Error('staging-preview-provider-env-scope-refused');
    if (![...keys, ...FORBIDDEN_PREVIEW_KEYS].includes(item.key)) return [];
    const targets = typeof item.target === 'string' ? [item.target] : item.target;
    if (!Array.isArray(targets) || targets.some(target => typeof target !== 'string'))
      throw new Error('staging-preview-provider-env-scope-refused');
    return targets.includes('preview') ? [{ item, targets }] : [];
  });
  if (entries.some(({ item }) => FORBIDDEN_PREVIEW_KEYS.includes(item.key)))
    throw new Error('staging-preview-provider-redis-refused');
  const revisions = [];
  for (const key of keys) {
    const matches = entries.filter(({ item }) => item.key === key);
    if (key === 'SUPABASE_URL' && !matches.length) continue;
    const [{ item, targets } = {}] = matches;
    if (
      matches.length !== 1 ||
      targets.length !== 1 ||
      item.gitBranch ||
      item.customEnvironmentIds?.length ||
      !/^[A-Za-z0-9_-]+$/u.test(item.id ?? '') ||
      !Number.isSafeInteger(item.updatedAt ?? item.createdAt)
    )
      throw new Error('staging-preview-provider-env-scope-refused');
    revisions.push([key, item.id, item.updatedAt ?? item.createdAt]);
  }
  return createHash('sha256').update(JSON.stringify(revisions)).digest('hex');
}

export async function verifyLegacyAlias(env, request = fetch) {
  const read = providerReader(env, request);
  const alias = await read(`/v4/aliases/${LEGACY_ALIAS}`);
  if (
    alias.alias !== LEGACY_ALIAS ||
    alias.projectId !== LEGACY_PROJECT ||
    (alias.teamId != null && alias.teamId !== env.VERCEL_ORG_ID) ||
    alias.deploymentId !== LEGACY_DEPLOYMENT ||
    alias.deletedAt != null ||
    alias.redirect != null
  )
    throw new Error('staging-preview-legacy-alias-changed');
}

function validMapping(alias, env) {
  return (
    alias?.projectId === PREVIEW_PROJECT_ID &&
    alias.redirect == null &&
    alias.deletedAt == null &&
    (alias.teamId == null || alias.teamId === env.VERCEL_ORG_ID) &&
    !Object.keys(alias.protectionBypass ?? {}).length
  );
}

export async function canonicalDeploymentId(env, request = fetch) {
  const alias = await providerReader(env, request)(`/v4/aliases/${LEGACY_ALIAS}`);
  if (
    !validMapping(alias, env) ||
    alias.alias !== LEGACY_ALIAS ||
    !/^dpl_[a-zA-Z0-9]+$/u.test(alias.deploymentId ?? '')
  )
    throw new Error('staging-preview-canonical-ownership-refused');
  return alias.deploymentId;
}

async function protectedInventory(env, request, canonical) {
  const read = providerReader(env, request);
  const filter = { projectId: PREVIEW_PROJECT_ID, limit: '20' };
  const path = `/v9/projects/${PREVIEW_PROJECT_ID}`;
  const project = await read(path);
  if (
    project.id !== PREVIEW_PROJECT_ID ||
    project.name !== PREVIEW_PROJECT ||
    project.accountId !== env.VERCEL_ORG_ID
  )
    throw new Error('staging-preview-provider-project-mismatch');
  const protectedScope = rule =>
    canonical ? rule?.deploymentType === 'all' : PREVIEW_PROTECTION.has(rule?.deploymentType);
  if (![project.ssoProtection, project.passwordProtection].some(protectedScope))
    throw new Error('staging-preview-protection-disabled');
  const domains = await inventory(read, path + '/domains', 'domains');
  const expected = canonical ? [DEFAULT_DOMAIN, LEGACY_ALIAS] : [DEFAULT_DOMAIN];
  if (
    domains.length !== expected.length ||
    domains.some(
      domain =>
        !expected.includes(domain.name) ||
        domain.projectId !== PREVIEW_PROJECT_ID ||
        domain.verified !== true ||
        domain.redirect != null ||
        domain.gitBranch != null ||
        domain.customEnvironmentId != null
    )
  )
    throw new Error('staging-preview-unexpected-project-domains');
  const aliases = await inventory(read, '/v4/aliases', 'aliases', filter);
  if (
    aliases.some(
      alias =>
        !validMapping(alias, env) ||
        (!expected.includes(alias.alias) &&
          !/^interdomestik-staging-[a-z0-9-]+\.vercel\.app$/u.test(alias.alias ?? ''))
    )
  )
    throw new Error('staging-preview-existing-project-alias');
  const deployments = await inventory(read, '/v7/deployments', 'deployments', filter);
  return { read, deployments, mapping: aliases.find(alias => alias.alias === LEGACY_ALIAS) };
}

async function backendRevision(read) {
  const envs = await inventory(read, `/v10/projects/${PREVIEW_PROJECT_ID}/env`, 'envs', {
    decrypt: 'false',
  });
  return readPreviewBackendRevision(envs);
}

export async function requireEmptyProtectedProject(env, request = fetch) {
  const { read, deployments } = await protectedInventory(env, request, false);
  if (
    deployments.some(
      deployment =>
        deployment.projectId !== PREVIEW_PROJECT_ID || deployment.target !== 'production'
    )
  )
    throw new Error('staging-preview-project-not-empty');
  const revision = await backendRevision(read);
  await verifyLegacyAlias(env, request);
  return revision;
}

export async function inspectRepeatProject(env, request = fetch) {
  const canonical = env.CD_STAGING_PREVIEW_MODE === 'canonical';
  if (!canonical && env.CD_STAGING_PREVIEW_MODE !== 'candidate-only')
    throw new Error('staging-preview-mode-required');
  const { read, deployments, mapping } = await protectedInventory(env, request, canonical);
  const previews = new Set();
  for (const row of deployments) {
    const id = row.uid ?? row.id;
    if (
      row.projectId !== PREVIEW_PROJECT_ID ||
      !/^dpl_[a-zA-Z0-9]+$/u.test(id) ||
      (row.teamId != null && row.teamId !== env.VERCEL_ORG_ID) ||
      (row.ownerId != null && row.ownerId !== env.VERCEL_ORG_ID) ||
      (row.id != null && row.id !== id) ||
      ![null, 'production'].includes(row.target) ||
      row.customEnvironmentId != null
    )
      throw new Error('staging-preview-deployment-inventory-refused');
    if (row.target === null) previews.add(id);
  }
  if (!previews.size) throw new Error('staging-preview-bootstrap-required');
  const revision = await backendRevision(read);
  if (!canonical) {
    await verifyLegacyAlias(env, request);
    return { revision, sourceId: LEGACY_DEPLOYMENT, previews };
  }
  const sourceId = await canonicalDeploymentId(env, request);
  if (mapping?.deploymentId !== sourceId || !previews.has(sourceId))
    throw new Error('staging-preview-canonical-inventory-mismatch');
  return { revision, sourceId, previews };
}

export async function identifyPreview(host, env, request = fetch) {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u.test(host) || host === DEFAULT_DOMAIN)
    throw new Error('staging-preview-invalid-immutable-host');
  const read = providerReader(env, request);
  const deploy = await read(`/v13/deployments/${host}`);
  return assertPreviewIdentity(deploy, host, env);
}

export function assertPreviewIdentity(deploy, host, env) {
  if (
    !/^dpl_[a-zA-Z0-9]+$/u.test(deploy.id ?? '') ||
    deploy.url !== host ||
    deploy.projectId !== PREVIEW_PROJECT_ID ||
    deploy.ownerId !== env.VERCEL_ORG_ID ||
    (deploy.teamId != null && deploy.teamId !== env.VERCEL_ORG_ID) ||
    deploy.customEnvironmentId != null ||
    (env.PREVIEW_DEPLOYMENT_ID != null && deploy.id !== env.PREVIEW_DEPLOYMENT_ID) ||
    (deploy.team?.id != null && deploy.team.id !== env.VERCEL_ORG_ID) ||
    deploy.readyState !== 'READY' ||
    deploy.target !== null
  )
    throw new Error('staging-preview-deployment-identity-refused');
  return { id: deploy.id, host: deploy.url };
}
