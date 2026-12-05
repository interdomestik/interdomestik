import assert from 'node:assert/strict';
import test from 'node:test';
import { verifyPreviewHealth } from './vercel-staging-preview-bootstrap.mjs';
import {
  BACKEND_KEYS,
  identifyPreview,
  PREVIEW_PROJECT_ID,
  requireEmptyProtectedProject,
} from './vercel-staging-preview-provider.mjs';

const SHA = '1'.repeat(40);
const TEAM = 'team_example';
const HOST = 'interdomestik-staging-candidate.vercel.app';
const LEGACY_HOST = 'staging.interdomestik.com';
const BYPASS = 'unit-bypass-canary';
const STAGING_ENV = {
  VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID,
  VERCEL_ORG_ID: TEAM,
  VERCEL_TOKEN: 'unit-provider-canary',
  VERCEL_AUTOMATION_BYPASS_SECRET: BYPASS,
  GITHUB_SHA: SHA,
  GITHUB_RUN_ID: '100',
};
const collection = (name, rows) => ({
  [name]: rows,
  pagination: { count: rows.length, next: null },
});
const json = value => new Response(JSON.stringify(value), { status: 200 });
const LEGACY = {
  alias: LEGACY_HOST,
  projectId: 'prj_K0HT5WpYJUloEmRppA4CBfoY8KtJ',
  deploymentId: 'dpl_67ZyZ59NGLqWL8WsoMoYhcgxtYGb',
};
const HEALTH = { status: 'healthy', build: { commitSha: SHA } };
const DEPLOYMENT = {
  id: 'dpl_Candidate',
  url: HOST,
  ownerId: TEAM,
  projectId: PREVIEW_PROJECT_ID,
  readyState: 'READY',
  target: null,
};
const providerPaths = {
  project: `/v9/projects/${PREVIEW_PROJECT_ID}`,
  domains: `/v9/projects/${PREVIEW_PROJECT_ID}/domains`,
  env: `/v10/projects/${PREVIEW_PROJECT_ID}/env`,
  legacy: `/v4/aliases/${LEGACY_HOST}`,
  deploy: `/v13/deployments/${HOST}`,
};

function previewEnvInventory() {
  return BACKEND_KEYS.map((key, index) => ({
    key,
    id: `env_example${index}`,
    target: ['preview'],
    updatedAt: 12,
  }));
}

function providerFixture(overrides = {}) {
  const calls = [];
  const request = async (url, init) => {
    calls.push({ url, init });
    assert.ok(init.method === undefined || init.method === 'GET');
    if (url.hostname === HOST) {
      if (overrides.health) return overrides.health(init);
      return init.headers ? json(HEALTH) : new Response(null, { status: 401 });
    }
    assert.equal(url.hostname, 'api.vercel.com');
    assert.equal(url.searchParams.get('teamId'), TEAM);
    assert.equal(init.headers.authorization, 'Bearer unit-provider-canary');
    assert.equal(init.headers['x-vercel-protection-bypass'], undefined);
    const defaults = {
      [providerPaths.project]: {
        id: PREVIEW_PROJECT_ID,
        name: 'interdomestik-staging',
        accountId: TEAM,
        ssoProtection: { deploymentType: 'preview' },
      },
      [providerPaths.domains]: collection('domains', [
        { name: 'interdomestik-staging.vercel.app', projectId: PREVIEW_PROJECT_ID, verified: true },
      ]),
      [providerPaths.env]: { envs: previewEnvInventory() },
      '/v4/aliases': collection('aliases', []),
      '/v7/deployments': collection('deployments', []),
      [providerPaths.legacy]: LEGACY,
      [providerPaths.deploy]: DEPLOYMENT,
    };
    if (['/v4/aliases', '/v7/deployments'].includes(url.pathname))
      assert.equal(url.searchParams.get('projectId'), PREVIEW_PROJECT_ID);
    if (url.pathname === providerPaths.env) assert.equal(url.searchParams.get('decrypt'), 'false');
    const result = Object.hasOwn(overrides, url.pathname)
      ? overrides[url.pathname]
      : defaults[url.pathname];
    assert.ok(result !== undefined, url.pathname);
    return result instanceof Response ? result : json(result);
  };
  return { request, calls };
}

test('verified project, protection, default-only domains, and terminal empty collections pass', async () => {
  const { request, calls } = providerFixture();
  await requireEmptyProtectedProject(STAGING_ENV, request);
  assert.equal(calls.length, 6);
});

test('missing or foreign project ID and absent bypass refuse before provider access', async () => {
  for (const projectId of [undefined, '', '{', '{}', 'prj_wrong']) {
    const { request, calls } = providerFixture();
    await assert.rejects(
      requireEmptyProtectedProject({ ...STAGING_ENV, VERCEL_PROJECT_ID: projectId }, request),
      /project-mismatch/u
    );
    assert.equal(calls.length, 0);
  }
  const { request, calls } = providerFixture();
  await assert.rejects(
    requireEmptyProtectedProject({ ...STAGING_ENV, VERCEL_AUTOMATION_BYPASS_SECRET: '' }, request),
    /bypass-missing/u
  );
  assert.equal(calls.length, 0);
});

test('malformed and incomplete inventories never prove a project is empty', async () => {
  const invalid = [
    new Response('', { status: 200 }),
    new Response('{', { status: 200 }),
    null,
    {},
    { deployments: [] },
    { deployments: [], pagination: { count: 0, next: 'cursor' } },
    { deployments: [], pagination: { count: 4, next: null } },
    collection('deployments', [{ readyState: 'ERROR' }]),
  ];
  for (const value of invalid) {
    const { request } = providerFixture({ '/v7/deployments': value });
    await assert.rejects(
      requireEmptyProtectedProject(STAGING_ENV, request),
      /provider-read-refused|invalid-deployments-inventory|project-not-empty/u
    );
  }
});

test('live target alias, wrong team, absent protection, scoped backend conflict or changed legacy alias refuses', async () => {
  const cases = [
    [
      { '/v4/aliases': collection('aliases', [{ alias: 'custom.example.com' }]) },
      /existing-project-alias/u,
    ],
    [
      {
        [providerPaths.project]: {
          id: PREVIEW_PROJECT_ID,
          name: 'interdomestik-staging',
          accountId: 'team_other',
        },
      },
      /provider-project-mismatch/u,
    ],
    [
      {
        [providerPaths.project]: {
          id: PREVIEW_PROJECT_ID,
          name: 'interdomestik-staging',
          accountId: TEAM,
        },
      },
      /protection-disabled/u,
    ],
    [{ [providerPaths.domains]: collection('domains', []) }, /unexpected-project-domains/u],
    [
      {
        [providerPaths.env]: {
          envs: previewEnvInventory().map(item => ({ ...item, gitBranch: 'main' })),
        },
      },
      /provider-env-scope-refused/u,
    ],
    [{ [providerPaths.legacy]: { ...LEGACY, deploymentId: 'dpl_Other' } }, /legacy-alias-changed/u],
  ];
  for (const [overrides, error] of cases)
    await assert.rejects(
      requireEmptyProtectedProject(STAGING_ENV, providerFixture(overrides).request),
      error
    );
});

test('environment inventory proves completeness, handles both target forms and pins its revisions', async () => {
  const entries = previewEnvInventory();
  const sample = await requireEmptyProtectedProject(STAGING_ENV, providerFixture().request);
  const override = document => providerFixture({ [providerPaths.env]: document }).request;
  const asString = entries.map(item => ({ ...item, target: 'preview' }));
  assert.equal(
    await requireEmptyProtectedProject(STAGING_ENV, override(collection('envs', asString))),
    sample
  );
  const updated = entries.map(item => ({ ...item, updatedAt: 20 }));
  assert.notEqual(
    await requireEmptyProtectedProject(STAGING_ENV, override({ envs: updated })),
    sample
  );
  await assert.rejects(
    requireEmptyProtectedProject(
      STAGING_ENV,
      override({ envs: entries, pagination: { count: entries.length, next: 123 } })
    ),
    /invalid-envs-inventory/u
  );
  await assert.rejects(
    requireEmptyProtectedProject(
      STAGING_ENV,
      override({ envs: [...entries, { ...entries[0], target: 'preview', gitBranch: 'main' }] })
    ),
    /provider-env-scope-refused/u
  );
  for (const target of [['preview'], 'preview']) {
    await assert.rejects(
      requireEmptyProtectedProject(
        STAGING_ENV,
        override({ envs: [...entries, { key: 'UPSTASH_REDIS_REST_URL', target }] })
      ),
      /provider-redis-refused/u
    );
  }
});

test('deployment is identified before sending a bypass header and protected health proves the exact SHA', async () => {
  const { request, calls } = providerFixture();
  const proof = await verifyPreviewHealth(HOST, STAGING_ENV, request);
  assert.deepEqual(proof, {
    runId: '100',
    deploymentId: DEPLOYMENT.id,
    hostname: HOST,
    readyState: 'READY',
    health: 'healthy',
    anonymousStatus: 401,
    legacyCanonicalAlias: 'unchanged',
    sha: SHA,
  });
  assert.equal(calls[0].url.pathname, providerPaths.deploy);
  assert.equal(calls[1].url.pathname, '/api/health');
  assert.equal(calls[1].init.headers, undefined);
  assert.equal(calls[2].init.headers['x-vercel-protection-bypass'], BYPASS);
  assert.equal(calls[2].init.redirect, 'manual');
  assert.equal(calls[3].url.pathname, providerPaths.legacy);
});

test('no application request is allowed on a false deployment identity', async () => {
  for (const changes of [
    { projectId: 'prj_wrong' },
    { ownerId: 'team_other' },
    { team: { id: 'team_other' } },
    { readyState: 'BUILDING' },
    { target: 'production' },
    { target: undefined },
    { url: 'untrusted.vercel.app' },
  ]) {
    const { request, calls } = providerFixture({
      [providerPaths.deploy]: { ...DEPLOYMENT, ...changes },
    });
    await assert.rejects(
      verifyPreviewHealth(HOST, STAGING_ENV, request),
      /deployment-identity-refused/u
    );
    assert.equal(calls.length, 1);
  }
  const { request, calls } = providerFixture();
  await assert.rejects(
    identifyPreview(`${HOST}/attacker`, STAGING_ENV, request),
    /invalid-immutable-host/u
  );
  assert.equal(calls.length, 0);
});

test('public or forged health and bypass redirects never report success', async () => {
  for (const [health, error] of [
    [() => json(HEALTH), /unprotected/u],
    [init => new Response(null, { status: init.headers ? 302 : 403 }), /health-failed/u],
    [
      init =>
        init.headers
          ? json({ ...HEALTH, build: { commitSha: '2'.repeat(40) } })
          : new Response(null, { status: 403 }),
      /health-identity-mismatch/u,
    ],
  ])
    await assert.rejects(
      verifyPreviewHealth(HOST, STAGING_ENV, providerFixture({ health }).request),
      error
    );
});
