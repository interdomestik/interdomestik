import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPreviewHealth } from './vercel-staging-preview-bootstrap.mjs';
import {
  PREVIEW_PROJECT_ID,
  requireEmptyProtectedProject,
} from './vercel-staging-preview-provider.mjs';

const TEAM = 'team_example';
const STAGING_ENV = {
  VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID,
  VERCEL_ORG_ID: TEAM,
  VERCEL_TOKEN: 'unit-provider-canary',
  VERCEL_AUTOMATION_BYPASS_SECRET: 'unit-bypass-canary',
};
const collection = (name, rows) => ({
  [name]: rows,
  pagination: { count: rows.length, next: null },
});
const json = value => new Response(JSON.stringify(value), { status: 200 });

function fixture(overrides = {}) {
  return async url => {
    const defaults = {
      [`/v9/projects/${PREVIEW_PROJECT_ID}`]: {
        id: PREVIEW_PROJECT_ID,
        name: 'interdomestik-staging',
        accountId: TEAM,
        ssoProtection: { deploymentType: 'preview' },
      },
      [`/v9/projects/${PREVIEW_PROJECT_ID}/domains`]: collection('domains', [
        { name: 'interdomestik-staging.vercel.app', projectId: PREVIEW_PROJECT_ID, verified: true },
      ]),
      [`/v10/projects/${PREVIEW_PROJECT_ID}/env`]: {
        envs: [
          'BETTER_AUTH_SECRET',
          'BETTER_AUTH_URL',
          'DATABASE_URL',
          'DATABASE_URL_RLS',
          'NEXT_PUBLIC_SUPABASE_ANON_KEY',
          'NEXT_PUBLIC_SUPABASE_URL',
          'SUPABASE_PRODUCTION_PROJECT_REF',
        ].map((key, index) => ({
          key,
          id: `env_example${index}`,
          target: ['preview'],
          updatedAt: 12,
        })),
      },
      '/v4/aliases': collection('aliases', []),
      '/v7/deployments': collection('deployments', []),
      '/v4/aliases/staging.interdomestik.com': {
        alias: 'staging.interdomestik.com',
        projectId: 'prj_K0HT5WpYJUloEmRppA4CBfoY8KtJ',
        deploymentId: 'dpl_67ZyZ59NGLqWL8WsoMoYhcgxtYGb',
      },
    };
    return json(
      Object.hasOwn(overrides, url.pathname) ? overrides[url.pathname] : defaults[url.pathname]
    );
  };
}

test('seed production deployment with default vercel.app aliases passes while preview deployments refuse', async () => {
  await requireEmptyProtectedProject(
    STAGING_ENV,
    fixture({
      '/v4/aliases': collection('aliases', [
        { alias: 'interdomestik-staging.vercel.app', projectId: PREVIEW_PROJECT_ID },
        { alias: 'interdomestik-staging-ecohub.vercel.app', projectId: PREVIEW_PROJECT_ID },
      ]),
      '/v7/deployments': collection('deployments', [
        { id: 'dpl_SeedProd', projectId: PREVIEW_PROJECT_ID, target: 'production' },
      ]),
    })
  );

  await assert.rejects(
    requireEmptyProtectedProject(
      STAGING_ENV,
      fixture({
        '/v7/deployments': collection('deployments', [
          { id: 'dpl_ExistingPreview', projectId: PREVIEW_PROJECT_ID, target: null },
        ]),
      })
    ),
    /project-not-empty/u
  );
});

test('verifyPreviewHealth accepts Vercel SSO 302 redirect to vercel.com/sso-api for anonymous requests', async () => {
  const sha = '1'.repeat(40);
  const host = 'interdomestik-staging-candidate.vercel.app';
  const env = { ...STAGING_ENV, GITHUB_SHA: sha, GITHUB_RUN_ID: '101' };
  const baseRequest = fixture({
    [`/v13/deployments/${host}`]: {
      id: 'dpl_Candidate',
      url: host,
      ownerId: TEAM,
      projectId: PREVIEW_PROJECT_ID,
      readyState: 'READY',
      target: null,
    },
  });
  const proof = await verifyPreviewHealth(host, env, async (url, init) => {
    if (url.hostname === host) {
      return init?.headers
        ? json({ status: 'healthy', build: { commitSha: sha } })
        : new Response(null, {
            status: 302,
            headers: {
              location: 'https://vercel.com/sso-api?url=https%3A%2F%2Fexample.vercel.app',
            },
          });
    }
    return baseRequest(url, init);
  });
  assert.equal(proof.anonymousStatus, 302);
});
