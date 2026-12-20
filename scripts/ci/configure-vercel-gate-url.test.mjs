import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { movePreview } from './vercel-staging-alias-state.mjs';
import {
  BACKEND_KEYS,
  PREVIEW_PROJECT_ID as projectId,
  inspectRepeatProject,
} from './vercel-staging-preview-provider.mjs';
import {
  validatePreviewReceipt,
  aliasStagingDeployment,
  cleanHostname,
  requireHostname,
  resolveGateUrl,
} from './configure-vercel-gate-url.mjs';

test('cleanHostname strips protocol, path, and port', () => {
  assert.equal(
    cleanHostname('https://Staging.Interdomestik.com/path:ignored'),
    'staging.interdomestik.com'
  );
  assert.equal(cleanHostname('deploy.example.vercel.app:443'), 'deploy.example.vercel.app');
});

test('requireHostname rejects unsafe alias values', () => {
  assert.throws(() => requireHostname('host', 'https://bad host.example'), /valid hostname/u);
  assert.throws(() => requireHostname('host', '-flag.example'), /valid hostname/u);
  assert.throws(() => requireHostname('host', 'bad..example'), /valid hostname/u);
  assert.throws(() => requireHostname('host', 'bad.example.'), /valid hostname/u);
  assert.throws(() => requireHostname('host', ''), /valid hostname/u);
});

test('resolveGateUrl keeps non-staging deploys on deployment host', async () => {
  const result = await resolveGateUrl('https://deploy.vercel.app', 'deploy.vercel.app', {
    DEPLOY_ENVIRONMENT: 'production',
    DEPLOY_PRODUCTION: 'true',
  });
  assert.deepEqual(result, {
    gateBaseUrl: 'https://deploy.vercel.app',
    gateHostname: 'deploy.vercel.app',
  });
});

test('resolveGateUrl aliases staging to canonical gate host', async () => {
  const calls = [];
  const result = await resolveGateUrl(
    'https://deploy.vercel.app',
    'deploy.vercel.app',
    { DEPLOY_ENVIRONMENT: 'staging', DEPLOY_PRODUCTION: 'false', VERCEL_TOKEN: 'token' },
    (...args) => calls.push(args)
  );
  assert.deepEqual(calls, [
    [
      'deploy.vercel.app',
      'staging.interdomestik.com',
      { DEPLOY_ENVIRONMENT: 'staging', DEPLOY_PRODUCTION: 'false', VERCEL_TOKEN: 'token' },
    ],
  ]);
  assert.deepEqual(result, {
    gateBaseUrl: 'https://staging.interdomestik.com',
    gateHostname: 'staging.interdomestik.com',
  });
});

test('resolveGateUrl fails closed when staging alias assignment fails', async () => {
  await assert.rejects(
    () =>
      resolveGateUrl(
        'https://deploy.vercel.app',
        'deploy.vercel.app',
        { DEPLOY_ENVIRONMENT: 'staging', DEPLOY_PRODUCTION: 'false', VERCEL_TOKEN: 'token' },
        async () => {
          throw new Error('Failed to assign canonical staging alias: 400');
        }
      ),
    /Failed to assign canonical staging alias: 400/u
  );
});

test('aliasStagingDeployment assigns aliases through the Vercel REST API', async () => {
  const calls = [];
  await aliasStagingDeployment(
    'deploy.vercel.app',
    'staging.interdomestik.com',
    { VERCEL_TOKEN: 'token' },
    async (url, init) => {
      calls.push({ url: String(url), init });
      return new Response('', { status: 200 });
    }
  );
  assert.equal(
    calls[0].url,
    'https://api.vercel.com/v2/deployments/deploy.vercel.app/aliases?slug=ecohub'
  );
  assert.equal(calls[0].init.headers.authorization, 'Bearer token');
  assert.equal(
    calls[0].init.body,
    JSON.stringify({ alias: 'staging.interdomestik.com', redirect: null })
  );
});

test('aliasStagingDeployment retries transient Vercel alias readiness failures', async () => {
  const statuses = [
    new Response('The deployment is not READY and can not be aliased', { status: 400 }),
    new Response('', { status: 200 }),
  ];
  const waits = [];

  await aliasStagingDeployment(
    'deploy.vercel.app',
    'staging.interdomestik.com',
    {
      VERCEL_TOKEN: 'token',
      STAGING_ALIAS_ATTEMPTS: '2',
      STAGING_ALIAS_RETRY_MS: '1',
    },
    async () => statuses.shift(),
    async ms => waits.push(ms)
  );

  assert.deepEqual(waits, [1]);
});

test('aliasStagingDeployment includes response body on hard alias failure', async () => {
  await assert.rejects(
    () =>
      aliasStagingDeployment(
        'deploy.vercel.app',
        'staging.interdomestik.com',
        { VERCEL_TOKEN: 'token', STAGING_ALIAS_ATTEMPTS: '1' },
        async () => new Response('The supplied alias is invalid', { status: 400 })
      ),
    /Failed to assign canonical staging alias: 400 The supplied alias is invalid/u
  );
});

test('configure helper does not shell out for alias assignment', () => {
  const source = readFileSync(new URL('./configure-vercel-gate-url.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /child_process|execFileSync|process\.env,\s*stdio/u);
});

const alias = 'staging.interdomestik.com';
const teamId = 'team_example';
const endpoint = (id, label, digit) => ({
  id,
  host: `interdomestik-staging-${label}-ecohub.vercel.app`,
  sha: digit.repeat(40),
});
const source = endpoint('dpl_Old', 'old', 'a');
const candidate = endpoint('dpl_New', 'new', 'b');
const env = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_RUN_ID: '13',
  GITHUB_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
  GITHUB_WORKFLOW_SHA: candidate.sha,
  GITHUB_SHA: candidate.sha,
  GITHUB_SERVER_URL: 'https://github.com',
  CD_TARGET: 'staging',
  CD_STAGING_PREVIEW_SHA: candidate.sha,
  CD_STAGING_PREVIEW_MODE: 'canonical',
  VERCEL_PROJECT_ID: projectId,
  VERCEL_ORG_ID: teamId,
  VERCEL_TOKEN: 'synthetic',
  VERCEL_AUTOMATION_BYPASS_SECRET: 'synthetic',
  PREVIEW_HOST: candidate.host,
  PREVIEW_SOURCE_ID: source.id,
  PREVIEW_DEPLOYMENT_ID: candidate.id,
};
const identities = { alias, teamId, projectId, source, candidate };
const receipt = { ...identities, version: 2, runId: '13', movement: 'assigning' };

const currentMain = command =>
  command === 'rev-parse' ? candidate.sha : candidate.sha + '\trefs/heads/main';
function mockProvider(current, options = {}) {
  let reads = 0;
  const writes = [];
  const list = (name, rows) => ({ [name]: rows, pagination: { count: rows.length, next: null } });
  const mapping = { alias, deploymentId: current.id, projectId };
  const request = (url, init) => {
    if (init.method === 'POST') {
      writes.push([url.pathname, url.searchParams.get('teamId'), JSON.parse(init.body)]);
      if (options.interrupt) throw new Error('response lost');
      return Response.json({});
    }
    if (url.hostname !== 'api.vercel.com') {
      if (!init.headers && !options.public) return new Response(null, { status: 401 });
      const target = [source, candidate].find(item => item.host === url.hostname) ?? current;
      return Response.json({
        status: options.unhealthy ? 'down' : 'healthy',
        build: { commitSha: target.sha },
      });
    }
    const path = '/v9/projects/' + projectId;
    const domain = name => ({ name, projectId, verified: true });
    const binding = (key, i) => ({ id: 'env_' + i, key, target: 'preview', updatedAt: 10 });
    const preview = ({ id }) => ({ uid: id, projectId, target: null });
    const documents = {
      [path]: {
        name: 'interdomestik-staging',
        id: projectId,
        accountId: teamId,
        ssoProtection: { deploymentType: options.scope ?? 'all' },
      },
      [path + '/domains']: list('domains', [
        domain('interdomestik-staging.vercel.app'),
        domain(alias),
      ]),
      ['/v10/projects/' + projectId + '/env']: { envs: BACKEND_KEYS.map(binding) },
      '/v4/aliases': list('aliases', [mapping]),
      '/v7/deployments': list('deployments', [source, candidate].map(preview)),
    };
    if (url.pathname === '/v4/aliases/' + alias) {
      return Response.json(++reads > 1 ? { ...mapping, ...options.drift } : mapping);
    }
    for (const row of [source, candidate]) {
      if (url.pathname === '/v13/deployments/' + row.host)
        return Response.json({
          ...preview(row),
          id: row.id,
          url: row.host,
          ownerId: teamId,
          readyState: 'READY',
          ...options[row.id],
        });
    }
    return Response.json(documents[url.pathname]);
  };
  return { request, writes };
}

test('an interrupted assignment restores only a verified movement to this candidate', async () => {
  const { request, writes } = mockProvider(source, { interrupt: true });
  const { revision } = await inspectRepeatProject(env, request);
  const pending = { ...receipt, backendRevision: revision };
  const context = { ...env, PREVIEW_BACKEND_REVISION: revision };
  validatePreviewReceipt(pending, context);
  const stale = movePreview(pending, false, context, { request, readGit: () => source.sha });
  await assert.rejects(stale, /stale-main/u);
  assert.deepEqual(writes, []);
  const assign = movePreview(pending, false, context, { request, readGit: currentMain });
  await assert.rejects(assign, /response lost/u);
  assert.deepEqual(writes, [
    ['/v2/deployments/dpl_New/aliases', teamId, { alias, redirect: null }],
  ]);
  const unmoved = mockProvider(source);
  await assert.rejects(movePreview(pending, true, context, unmoved), /source-changed/u);
  assert.deepEqual(unmoved.writes, []);
  const moved = mockProvider(candidate);
  await movePreview(pending, true, context, moved);
  assert.deepEqual(moved.writes, [
    ['/v2/deployments/dpl_Old/aliases', teamId, { alias, redirect: null }],
  ]);
  for (const change of [
    { alias: 'mk.staging.interdomestik.com' },
    { alias: 'interdomestik.com' },
    { projectId: 'prj_other' },
    { source: candidate },
    { movement: 'restored' },
    { runId: '12' },
    { candidate: { ...candidate, sha: source.sha } },
    { backendRevision: 'a'.repeat(64) },
  ])
    assert.throws(
      () => validatePreviewReceipt({ ...pending, ...change }, context),
      /invalid-receipt/u
    );
});

test('assignment and recovery refuse stale or foreign ownership, protection loss and unhealthy targets', async () => {
  const { revision } = await inspectRepeatProject(env, mockProvider(source).request);
  const ready = { ...receipt, backendRevision: revision };
  const context = { ...env, PREVIEW_BACKEND_REVISION: revision };
  for (const restoring of [false, true]) {
    for (const options of [
      { drift: { deploymentId: 'dpl_Other' } },
      { drift: { projectId: 'prj_other' } },
      { drift: { protectionBypass: { exception: {} } } },
      { scope: 'all_except_custom_domains' },
      { dpl_New: { ownerId: 'team_wrong' } },
      { dpl_Old: { projectId: 'prj_wrong' } },
      { dpl_Old: { target: 'production' } },
      { dpl_New: { id: 'dpl_later' } },
      { public: true },
      { unhealthy: true },
    ]) {
      const { request, writes } = mockProvider(restoring ? candidate : source, options);
      const move = movePreview(ready, restoring, context, { request, readGit: currentMain });
      await assert.rejects(move, /staging-preview-/u);
      assert.deepEqual(writes, []);
    }
  }
});
