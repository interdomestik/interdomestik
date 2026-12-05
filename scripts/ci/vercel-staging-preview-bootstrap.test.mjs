import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import yaml from 'js-yaml';
import { assertPreviewBackend } from './vercel-staging-preview-backend.mjs';
import {
  assertPreviewAttestation,
  isPreviewBootstrap,
  verifyPreviewHealth,
} from './vercel-staging-preview-bootstrap.mjs';
import {
  BACKEND_KEYS,
  identifyPreview,
  PREVIEW_PROJECT_ID,
  requireEmptyProtectedProject,
} from './vercel-staging-preview-provider.mjs';

const SHA = '1'.repeat(40);
const TEAM = 'team_example';
const STAGING_REF = 'a'.repeat(20);
const PROD_REF = 'b'.repeat(20);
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
  STAGING_PREVIEW_BOOTSTRAP_SUPABASE_REF: STAGING_REF,
  SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
};
const DISPATCH = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_RUN_ATTEMPT: '1',
  CD_TARGET: 'staging-preview-bootstrap',
  CD_STAGING_PREVIEW_SHA: SHA,
  GITHUB_SHA: SHA,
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

test('only a fresh exact main dispatch can select the preview bootstrap', () => {
  assert.equal(isPreviewBootstrap(DISPATCH), true);
  for (const target of [undefined, 'staging', 'production'])
    assert.equal(isPreviewBootstrap({ CD_TARGET: target }), false);
  for (const changes of [
    { GITHUB_EVENT_NAME: 'push' },
    { GITHUB_REF: 'refs/tags/v1' },
    { GITHUB_REPOSITORY: 'fork/interdomestik' },
    { GITHUB_RUN_ATTEMPT: '2' },
    { CD_STAGING_PREVIEW_SHA: undefined },
    { CD_STAGING_PREVIEW_SHA: '' },
    { CD_STAGING_PREVIEW_SHA: '{' },
    { CD_STAGING_PREVIEW_SHA: '{}' },
    { CD_STAGING_PREVIEW_SHA: '2'.repeat(40) },
  ])
    assert.throws(
      () => isPreviewBootstrap({ ...DISPATCH, ...changes }),
      /staging-preview-dispatch-refused/u
    );
  assert.throws(
    () => isPreviewBootstrap({ ...DISPATCH, CD_TARGET: 'production' }),
    /staging-preview-mode-required/u
  );
});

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

test('backend permits only the exact schema-only project bindings and runtime role', () => {
  const bindings = {
    NEXT_PUBLIC_SUPABASE_URL: `https://${STAGING_REF}.supabase.co`,
    SUPABASE_PRODUCTION_PROJECT_REF: PROD_REF,
    DATABASE_URL: `postgres://postgres:synthetic@db.${STAGING_REF}.supabase.co:5432/postgres?sslmode=require`,
    DATABASE_URL_RLS: `postgres://interdomestik_runtime_rls.${STAGING_REF}:synthetic@aws-0-eu.pooler.supabase.com:6543/postgres`,
  };
  assert.doesNotThrow(() => assertPreviewBackend(STAGING_ENV, bindings));
  for (const override of [
    { NEXT_PUBLIC_SUPABASE_URL: `https://${PROD_REF}.supabase.co` },
    { DATABASE_URL: bindings.DATABASE_URL.replace(STAGING_REF, PROD_REF) },
    { DATABASE_URL: bindings.DATABASE_URL + '&host=db.example.com' },
    {
      DATABASE_URL_RLS: bindings.DATABASE_URL_RLS.replace('interdomestik_runtime_rls', 'postgres'),
    },
    { DATABASE_URL_RLS: '' },
    { UPSTASH_REDIS_REST_URL: 'unapproved-redis' },
    { SUPABASE_PRODUCTION_PROJECT_REF: STAGING_REF },
  ])
    assert.throws(
      () => assertPreviewBackend(STAGING_ENV, { ...bindings, ...override }),
      /staging-preview-/u
    );
  assert.throws(
    () =>
      assertPreviewBackend(
        { ...STAGING_ENV, SUPABASE_PRODUCTION_PROJECT_REF: STAGING_REF },
        bindings
      ),
    /reference-refused/u
  );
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

test('browser proof checks the exact staging artifact and both SHA-256 digests', () => {
  const sourceImageDigest = `sha256:${'a'.repeat(64)}`;
  const vercelOutputDigest = `sha256:${'b'.repeat(64)}`;
  const env = {
    GITHUB_SHA: SHA,
    ATTESTED_IMAGE_DIGEST: sourceImageDigest,
    VERCEL_OUTPUT_DIGEST: vercelOutputDigest,
  };
  const proof = { environment: 'staging', commitSha: SHA, sourceImageDigest, vercelOutputDigest };
  assert.doesNotThrow(() => assertPreviewAttestation(proof, env));
  for (const key of Object.keys(proof))
    assert.throws(
      () => assertPreviewAttestation({ ...proof, [key]: 'wrong' }, env),
      /attestation-mismatch/u
    );
});

const load = path => yaml.load(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

test('preview dispatch is isolated from ordinary staging, production, and alias rollback jobs', () => {
  const { jobs, on } = load('.github/workflows/cd.yml');
  const preview = jobs['bootstrap-staging-preview'];
  const action = preview.steps.find(step => step.id === 'preview');
  assert.ok(on.workflow_dispatch.inputs.target.options.includes('staging-preview-bootstrap'));
  assert.match(preview.if, /outputs\.bootstrap == 'true'/u);
  assert.deepEqual(preview.needs, ['scope', 'build-staging']);
  assert.deepEqual(preview.environment, { name: 'staging' });
  assert.equal(action.with.environment, 'staging');
  assert.equal(action.with.production, 'false');
  assert.equal(action.with['preview-bootstrap'], 'true');
  assert.equal(action.env.DATABASE_URL, undefined);
  assert.equal(action.env.DATABASE_URL_RLS, undefined);
  assert.doesNotMatch(
    JSON.stringify(preview.steps),
    /configure-vercel-gate-url|release:gate:raw|release-gate-password|assign.*alias/u
  );
  for (const name of ['deploy-staging', 'e2e-staging', 'rollback-staging-alias'])
    assert.match(jobs[name].if, /outputs\.bootstrap == 'false'/u);
  for (const name of [
    'production-evidence',
    'build-production',
    'deploy-production',
    'verify-production',
  ])
    assert.match(jobs[name].if, /inputs\.target == 'production'.*github\.event_name == 'push'/u);
});

test('executing the actual composite deploy shell in preview mode reaches a preview deploy and never reaches alias code', () => {
  const action = load('.github/actions/trigger-digest-verified-deploy/action.yml');
  const deploy = action.runs.steps.find(step => step.id === 'deploy');
  const mock = `node() {
    printf '%s\\n' "$*" >&2
    case "$1" in
      *hash-vercel-output*) printf '%s\\n' "$VERCEL_OUTPUT_DIGEST" ;;
      *run-vercel-deploy*) test -z "$(printenv VERCEL_AUTOMATION_BYPASS_SECRET)" || return 11; printf '%s\\n' 'https://${HOST}' ;;
      *fetch-vercel-attestation*) printf '%s\\n' '{}' ;;
      *configure-vercel-gate-url*) return 10 ;;
    esac
  }
  `;
  const result = spawnSync('bash', ['-c', mock + deploy.run], {
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH,
      GITHUB_OUTPUT: '/dev/null',
      PREVIEW_BOOTSTRAP: 'true',
      DEPLOY_ENVIRONMENT: 'staging',
      DEPLOY_PRODUCTION: 'false',
      COMMIT_SHA: SHA,
      VERCEL_OUTPUT_DIGEST: 'digest',
      VERCEL_AUTOMATION_BYPASS_SECRET: BYPASS,
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /run-vercel-deploy-with-timeout.*--target=preview/u);
  assert.doesNotMatch(result.stderr, /configure-vercel-gate-url|--prod/u);
  const identify = result.stderr.indexOf('mjs identify');
  const attestation = result.stderr.indexOf('fetch-vercel-attestation');
  assert.ok(identify >= 0 && attestation > identify);
});
