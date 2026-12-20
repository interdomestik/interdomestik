import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyPreviewHealth, verifyRepeatInventory } from './vercel-staging-preview-bootstrap.mjs';
import {
  PREVIEW_PROJECT_ID,
  requireEmptyProtectedProject,
  inspectRepeatProject,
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

const REPEAT = { ...STAGING_ENV, CD_STAGING_PREVIEW_MODE: 'candidate-only' };
const deployment = index => ({ uid: 'dpl_' + index, projectId: PREVIEW_PROJECT_ID, target: null });
const list = '/v7/deployments';
const aliases = '/v4/aliases';
const envPath = `/v10/projects/${PREVIEW_PROJECT_ID}/env`;
const candidateFixture = overrides =>
  fixture({ [list]: collection('deployments', [deployment(1)]), ...overrides });

test('repeat requires a populated project and keeps the exact legacy mapping', async () => {
  await assert.rejects(inspectRepeatProject(REPEAT, fixture()), /bootstrap-required/u);
  for (const n of [1, 2, 5]) {
    const deployments = Array.from({ length: n }, (_, i) => deployment(i));
    const request = fixture({ [list]: collection('deployments', deployments) });
    assert.equal((await inspectRepeatProject(REPEAT, request)).previews.size, n);
    await assert.rejects(requireEmptyProtectedProject(REPEAT, request), /project-not-empty/u);
  }
  for (const override of [
    { [list]: collection('deployments', [{ ...deployment(1), projectId: 'prj_foreign' }]) },
    { [list]: collection('deployments', [{ ...deployment(1), target: 'staging' }]) },
    { [list]: collection('deployments', [{ ...deployment(1), teamId: 'team_other' }]) },
    { [aliases + '/staging.interdomestik.com']: { deploymentId: 'dpl_changed' } },
    {
      [aliases]: collection('aliases', [
        { alias: 'ks.staging.interdomestik.com', projectId: PREVIEW_PROJECT_ID },
      ]),
    },
  ])
    await assert.rejects(
      inspectRepeatProject(REPEAT, candidateFixture(override)),
      /staging-preview-/u
    );
});

test('all inventory pages are scoped, including a late foreign row and a cursor loop', async () => {
  const generated = i => ({
    alias: `interdomestik-staging-${i}.vercel.app`,
    projectId: PREVIEW_PROJECT_ID,
  });
  const load = (field, row, last, next = null) => {
    const path = field === 'aliases' ? aliases : list;
    const cursors = [];
    const request = async url => {
      if (url.pathname !== path) return candidateFixture()(url);
      assert.equal(url.searchParams.get('projectId'), PREVIEW_PROJECT_ID);
      assert.equal(url.searchParams.get('teamId'), TEAM);
      assert.equal(url.searchParams.get('limit'), '20');
      const until = url.searchParams.get('until');
      cursors.push(until);
      const items = until ? [last] : Array.from({ length: 20 }, (_, i) => row(i));
      return json({
        [field]: items,
        pagination: { count: items.length, next: until ? next : 100 },
      });
    };
    return { request, cursors };
  };
  for (const [field, row] of [
    ['aliases', generated],
    ['deployments', deployment],
  ]) {
    const { request, cursors } = load(field, row, row(20));
    await inspectRepeatProject(REPEAT, request);
    assert.deepEqual(cursors, [null, '100']);
    for (const [last, next] of [
      [row(19)],
      [row(20), 100],
      [row(20), 101],
      [{ ...row(20), projectId: 'prj_foreign' }],
    ]) {
      await assert.rejects(
        inspectRepeatProject(REPEAT, load(field, row, last, next).request),
        /invalid-.*-inventory|inventory-refused|existing-project-alias/u
      );
    }
  }
});

test('pulled backend and source must match the build, even with paginated environment metadata', async () => {
  const request = candidateFixture();
  const { revision, sourceId } = await inspectRepeatProject(REPEAT, request);
  const env = { ...REPEAT, PREVIEW_SOURCE_ID: sourceId, PREVIEW_BACKEND_REVISION: revision };
  const pages = timestamp => async url => {
    if (url.pathname !== envPath) return request(url);
    const { envs } = await (await request(url)).json();
    const second = url.searchParams.get('until') === '200';
    assert.equal(url.searchParams.get('decrypt'), 'false');
    envs.at(-1).updatedAt = timestamp;
    const entries = second ? envs.slice(4) : envs.slice(0, 4);
    return json({
      envs: entries,
      pagination: { count: entries.length, next: second ? null : 200 },
    });
  };
  await verifyRepeatInventory(env, pages(12));
  await assert.rejects(verifyRepeatInventory(env, pages(13)), /backend-revision-changed/u);
  await assert.rejects(
    verifyRepeatInventory({ ...env, PREVIEW_SOURCE_ID: 'dpl_new' }, request),
    /source-changed/u
  );
  await assert.rejects(
    verifyRepeatInventory({ ...env, PREVIEW_DEPLOYMENT_ID: 'dpl_new' }, request),
    /candidate-missing/u
  );
});

test('repeat launcher builds only from isolated pulled bindings and the exact linked team', async t => {
  const cwd = mkdtempSync(join(tmpdir(), 'repeat-bindings-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const node = join(cwd, 'node');
  copyFileSync(process.execPath, node);
  const fake = '#!/bin/sh\ntest "$*" = "--yes vercel@latest build"\n';
  writeFileSync(join(cwd, 'npx'), fake, { mode: 0o700 });
  mkdirSync(join(cwd, '.vercel'));
  const sha = '1'.repeat(40);
  const ref = 'a'.repeat(20);
  const workflow = 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main';
  const { revision, sourceId } = await inspectRepeatProject(REPEAT, candidateFixture());
  const env = {
    ...REPEAT,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_REF: 'refs/heads/main',
    GITHUB_RUN_ID: '1',
    GITHUB_REPOSITORY: 'interdomestik/interdomestik',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_SHA: sha,
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_WORKFLOW_SHA: sha,
    GITHUB_WORKFLOW_REF: workflow,
    CD_CALLER_WORKFLOW_REF: workflow,
    CD_TARGET: 'staging',
    CD_STAGING_PREVIEW_SHA: sha,
    ENABLE_VERCEL_DEPLOYMENTS: '1',
    INTERDOMESTIK_DEPLOY_ENV: 'staging',
    COMMIT_SHA: sha,
    ATTESTED_IMAGE_DIGEST: 'sha256:' + '2'.repeat(64),
    INTERDOMESTIK_STAGING_PREVIEW_REPEAT: 'true',
    PREVIEW_BACKEND_REVISION: revision,
    PREVIEW_SOURCE_ID: sourceId,
    STAGING_PREVIEW_BOOTSTRAP_SUPABASE_REF: ref,
    SUPABASE_PRODUCTION_PROJECT_REF: 'b'.repeat(20),
  };
  const script = fileURLToPath(new URL('./run-with-vercel-env-file.mjs', import.meta.url));
  const check = (role, orgId = TEAM, overrides = {}) => {
    const link = { orgId, projectId: PREVIEW_PROJECT_ID };
    writeFileSync(join(cwd, '.vercel/project.json'), JSON.stringify(link));
    writeFileSync(
      join(cwd, '.vercel/.env.preview.local'),
      [
        `NEXT_PUBLIC_SUPABASE_URL=https://${ref}.supabase.co`,
        `SUPABASE_PRODUCTION_PROJECT_REF=${env.SUPABASE_PRODUCTION_PROJECT_REF}`,
        `DATABASE_URL=postgres://postgres:synthetic@db.${ref}.supabase.co/postgres`,
        `DATABASE_URL_RLS=postgres://${role}:synthetic@db.${ref}.supabase.co/postgres`,
      ].join('\n')
    );
    const options = { cwd, env: { ...env, ...overrides }, encoding: 'utf8' };
    return spawnSync(node, [script, 'preview'], options);
  };
  const role = 'interdomestik_runtime_rls';
  for (const mode of ['candidate-only', 'canonical']) {
    const result = check(role, TEAM, { CD_STAGING_PREVIEW_MODE: mode });
    assert.equal(result.status, 0, result.stderr);
  }
  for (const result of [
    check('postgres'),
    check(role, 'team_other'),
    check(role, TEAM, { DATABASE_URL_RLS: 'wrong' }),
  ]) {
    assert.equal(result.status, 1);
    assert.match(result.stderr, /pulled-backend-refused/u);
  }
});
