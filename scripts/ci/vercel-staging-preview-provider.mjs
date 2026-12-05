export const PREVIEW_PROJECT_ID = 'prj_K6JBzSUkbezRWQk3TeU58bkRkihx';
const PREVIEW_PROJECT = 'interdomestik-staging';
const DEFAULT_DOMAIN = `${PREVIEW_PROJECT}.vercel.app`;
const LEGACY_ALIAS = 'staging.interdomestik.com';
const LEGACY_PROJECT = 'prj_K0HT5WpYJUloEmRppA4CBfoY8KtJ';
const LEGACY_DEPLOYMENT = 'dpl_67ZyZ59NGLqWL8WsoMoYhcgxtYGb';
export const BACKEND_KEYS = ['NEXT_PUBLIC_SUPABASE_URL', 'DATABASE_URL', 'DATABASE_URL_RLS'];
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
      if (response.status !== 200) throw new Error();
      const document = await response.json();
      if (!document || typeof document !== 'object' || Array.isArray(document)) throw new Error();
      return document;
    } catch {
      throw new Error('staging-preview-provider-read-refused');
    }
  };
}

function terminalCollection(document, field) {
  const entries = document[field];
  if (
    !Array.isArray(entries) ||
    document.pagination?.count !== entries.length ||
    document.pagination?.next !== null
  )
    throw new Error(`staging-preview-invalid-${field}-inventory`);
  return entries;
}

function assertUnambiguousPreviewBackend(document) {
  if (!Array.isArray(document.envs))
    throw new Error('staging-preview-provider-env-inventory-invalid');
  for (const key of BACKEND_KEYS) {
    const matches = document.envs.filter(
      item => item?.key === key && Array.isArray(item.target) && item.target.includes('preview')
    );
    if (
      matches.length !== 1 ||
      matches[0].target.length !== 1 ||
      matches[0].gitBranch ||
      matches[0].customEnvironmentIds?.length
    )
      throw new Error('staging-preview-provider-env-scope-refused');
  }
}

export async function verifyLegacyAlias(env, request = fetch) {
  const read = providerReader(env, request);
  const alias = await read(`/v4/aliases/${LEGACY_ALIAS}`);
  if (
    alias.alias !== LEGACY_ALIAS ||
    alias.projectId !== LEGACY_PROJECT ||
    alias.deploymentId !== LEGACY_DEPLOYMENT ||
    alias.deletedAt != null ||
    alias.redirect != null
  )
    throw new Error('staging-preview-legacy-alias-changed');
}

export async function requireEmptyProtectedProject(env, request = fetch) {
  const read = providerReader(env, request);
  const filter = { projectId: PREVIEW_PROJECT_ID, limit: '2' };
  const project = await read(`/v9/projects/${PREVIEW_PROJECT_ID}`);
  if (
    project.id !== PREVIEW_PROJECT_ID ||
    project.name !== PREVIEW_PROJECT ||
    project.accountId !== env.VERCEL_ORG_ID
  )
    throw new Error('staging-preview-provider-project-mismatch');
  if (
    ![project.ssoProtection, project.passwordProtection].some(rule =>
      PREVIEW_PROTECTION.has(rule?.deploymentType)
    )
  )
    throw new Error('staging-preview-protection-disabled');
  const domains = terminalCollection(
    await read(`/v9/projects/${PREVIEW_PROJECT_ID}/domains`),
    'domains'
  );
  if (
    domains.length !== 1 ||
    domains[0]?.name !== DEFAULT_DOMAIN ||
    domains[0].projectId !== PREVIEW_PROJECT_ID ||
    domains[0].verified !== true ||
    domains[0].redirect != null ||
    domains[0].gitBranch != null ||
    domains[0].customEnvironmentId != null
  )
    throw new Error('staging-preview-unexpected-project-domains');
  if (terminalCollection(await read('/v4/aliases', filter), 'aliases').length !== 0)
    throw new Error('staging-preview-existing-project-alias');
  if (terminalCollection(await read('/v7/deployments', filter), 'deployments').length !== 0)
    throw new Error('staging-preview-project-not-empty');
  assertUnambiguousPreviewBackend(
    await read(`/v10/projects/${PREVIEW_PROJECT_ID}/env`, { decrypt: 'false' })
  );
  await verifyLegacyAlias(env, request);
}

export async function identifyPreview(host, env, request = fetch) {
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.vercel\.app$/u.test(host) || host === DEFAULT_DOMAIN)
    throw new Error('staging-preview-invalid-immutable-host');
  const read = providerReader(env, request);
  const deploy = await read(`/v13/deployments/${host}`);
  if (
    !/^dpl_[a-zA-Z0-9]+$/u.test(deploy.id ?? '') ||
    deploy.url !== host ||
    deploy.projectId !== PREVIEW_PROJECT_ID ||
    (deploy.teamId || deploy.team?.id) !== env.VERCEL_ORG_ID ||
    deploy.readyState !== 'READY' ||
    (deploy.target !== null && deploy.target !== 'preview')
  )
    throw new Error('staging-preview-deployment-identity-refused');
  return { id: deploy.id, host };
}
