import assert from 'node:assert/strict';
import test from 'node:test';
import {
  boundedProviderText,
  CANONICAL_STAGING_ALIAS,
  confirmStagingAliasTarget,
  movePreview,
  restoreStagingAlias,
  snapshotStagingAlias,
} from './vercel-staging-alias-state.mjs';
import { PREVIEW_PROJECT_ID } from './vercel-staging-preview-provider.mjs';

const COMMIT = 'a'.repeat(40);
const METADATA = {
  environment: 'staging',
  commitSha: COMMIT,
  sourceImageDigest: `sha256:${'1'.repeat(64)}`,
  vercelOutputDigest: `sha256:${'2'.repeat(64)}`,
};
const attestationImpl = () => JSON.stringify(METADATA);
const DEPLOYMENT_ID = 'dpl_previous';
const HOST = 'interdomestik-web-old-ecohub.vercel.app';
const ALIAS_NAME = CANONICAL_STAGING_ALIAS;
const PROJECT_ID = 'prj_expected';
const TEAM_ID = 'team_expected';
const ENV = {
  VERCEL_AUTOMATION_BYPASS_SECRET: 'bypass-secret',
  VERCEL_ORG_ID: TEAM_ID,
  VERCEL_PROJECT_ID: PROJECT_ID,
  VERCEL_TOKEN: 'token-secret',
  GITHUB_RUN_ATTEMPT: '1',
};
const ALIAS_STATE = { alias: ALIAS_NAME, deploymentId: DEPLOYMENT_ID, projectId: PROJECT_ID };
const DEPLOYMENT = { id: DEPLOYMENT_ID, projectId: PROJECT_ID, teamId: TEAM_ID, url: HOST };
const DIRECT_HEALTH = `health:https://${HOST}/api/health:${COMMIT}`;
const ALIAS_MOVE = `alias:${HOST}:${ALIAS_NAME}:true`;
const CANONICAL_HEALTH = `health:https://${ALIAS_NAME}/api/health:${COMMIT}`;
const moveEnv = {
  ...ENV,
  VERCEL_PROJECT_ID: PREVIEW_PROJECT_ID,
  CD_TARGET: 'staging',
  CD_STAGING_PREVIEW_MODE: 'canonical',
  CD_STAGING_PREVIEW_SHA: COMMIT,
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_SHA: COMMIT,
  GITHUB_REPOSITORY: 'interdomestik/interdomestik',
  GITHUB_RUN_ATTEMPT: '1',
  GITHUB_RUN_ID: '13',
  GITHUB_WORKFLOW_REF: 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main',
  GITHUB_WORKFLOW_SHA: COMMIT,
};
const endpoints = { source: DEPLOYMENT, candidate: { id: 'dpl_New' } };
const moveReceipt = { ...endpoints, alias: ALIAS_NAME, teamId: TEAM_ID };
const invalidIds = ['dpl_x/../../v1/projects', 'dpl_x?teamId=other', 'dpl_', ['dpl_x'], undefined];
for (const restoring of [false, true]) {
  for (const side of ['source', 'candidate']) {
    test(`movePreview refuses invalid ${side} IDs before requests (restore=${restoring})`, async t => {
      const request = t.mock.fn();
      const error = { message: 'staging-preview-move-refused' };
      const move = id =>
        movePreview({ ...moveReceipt, [side]: { id } }, restoring, moveEnv, { request });
      await Promise.all(invalidIds.map(id => assert.rejects(move(id), error)));
      assert.equal(request.mock.callCount(), 0);
    });
  }
}
function response(body, status = 200) {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
}
function snapshotFetch({ alias = ALIAS_STATE, deployment = DEPLOYMENT } = {}) {
  const calls = [];
  return {
    calls,
    fetchImpl: (url, init) => {
      calls.push({ url: String(url), init });
      if (String(url).includes('/v4/aliases/')) return response(alias);
      if (String(url).includes('/v13/deployments/')) return response(deployment);
      throw new Error(`Unexpected request: ${url}`);
    },
  };
}
function restoreFixture(failOnHealth = 0) {
  const calls = [];
  const candidateHostname = 'interdomestik-web-candidate-ecohub.vercel.app';
  let healthChecks = 0;
  function healthImpl({ healthUrl, expectedCommitSha }) {
    healthChecks += 1;
    calls.push(`health:${healthUrl}:${expectedCommitSha}`);
    if (healthChecks === failOnHealth) throw new Error('Deployed build provenance mismatch');
  }
  return {
    calls,
    options: {
      commitSha: COMMIT,
      deploymentHostname: HOST,
      candidateHostname,
      env: ENV,
      fetchImpl: snapshotFetch({ deployment: { ...DEPLOYMENT, url: candidateHostname } }).fetchImpl,
      aliasImpl: async (hostname, alias, env, _fetch, _wait, beforeWrite) => {
        assert.equal(await beforeWrite(), undefined);
        calls.push(`alias:${hostname}:${alias}:${env === ENV}`);
      },
      healthImpl,
      confirmImpl: ({ expectedCommitSha }) =>
        healthImpl({ healthUrl: `https://${ALIAS_NAME}/api/health`, expectedCommitSha }),
    },
  };
}
test('snapshot authenticates alias/deployment ownership and captures exact commit', async () => {
  const fixture = snapshotFetch();
  const result = await snapshotStagingAlias({
    env: ENV,
    fetchImpl: fixture.fetchImpl,
    attestationImpl,
    healthImpl: ({ healthUrl }) => {
      assert.equal(healthUrl, `https://${HOST}/api/health`);
      return JSON.stringify({ build: { commitSha: COMMIT } });
    },
  });
  assert.deepEqual(result, {
    deploymentHostname: HOST,
    commitSha: COMMIT,
    previousHealth: { status: 'healthy' },
  });
  assert.equal(fixture.calls.length, 2);
  assert.equal(new URL(fixture.calls[1].url).pathname, `/v13/deployments/${DEPLOYMENT_ID}`);
  for (const call of fixture.calls) {
    assert.equal(call.init.headers.authorization, `Bearer ${ENV.VERCEL_TOKEN}`);
    assert.match(call.url, new RegExp(`teamId=${ENV.VERCEL_ORG_ID}`));
  }
});
test('snapshot fails closed for missing, redirected, or malformed aliases', async () => {
  for (const alias of [
    {},
    { ...ALIAS_STATE, redirect: 'other.example' },
    { alias: ALIAS_NAME, projectId: PROJECT_ID },
  ]) {
    const fixture = snapshotFetch({ alias });
    await assert.rejects(
      snapshotStagingAlias({ env: ENV, fetchImpl: fixture.fetchImpl }),
      /canonical staging alias|redirect|deploymentId/u
    );
  }
});
test('snapshot rejects alias project and foreign deployment ownership', async () => {
  for (const [alias, deployment] of [
    [{ ...ALIAS_STATE, projectId: 'prj_foreign' }],
    [undefined, { ...DEPLOYMENT, id: 'dpl_foreign' }],
    [undefined, { ...DEPLOYMENT, projectId: 'prj_foreign' }],
    [undefined, { ...DEPLOYMENT, teamId: 'team_foreign' }],
  ]) {
    const fixture = snapshotFetch({ alias, deployment });
    await assert.rejects(
      snapshotStagingAlias({ env: ENV, fetchImpl: fixture.fetchImpl }),
      /project ownership mismatch|deployment project\/team ownership mismatch/u
    );
  }
});
test('snapshot records malformed old health as unavailable instead of blocking recovery', async () => {
  const fixture = snapshotFetch();
  for (const body of [
    '',
    '<html>failure</html>',
    '{}',
    JSON.stringify({ build: { commitSha: 'ABC123' } }),
  ]) {
    const result = await snapshotStagingAlias({
      env: ENV,
      fetchImpl: fixture.fetchImpl,
      attestationImpl,
      healthImpl: () => body,
    });
    assert.equal(result.commitSha, COMMIT);
    assert.equal(result.previousHealth.status, 'unavailable');
  }
});
test('provider errors are bounded and redact secrets', async () => {
  await assert.rejects(
    snapshotStagingAlias({
      env: ENV,
      fetchImpl: () => response(`token=${ENV.VERCEL_TOKEN} ${'provider-noise '.repeat(200)}`, 503),
    }),
    error => {
      assert.doesNotMatch(error.message, new RegExp(ENV.VERCEL_TOKEN));
      assert.ok(error.message.length < 300);
      return true;
    }
  );
});
test('provider error redaction recognizes the Vercel protection bypass header', () => {
  const secret = 'dummy-bypass-value-never-log';
  const result = boundedProviderText(
    `Command failed: curl --header x-vercel-protection-bypass: ${secret} -- https://example.test`
  );
  assert.doesNotMatch(result, new RegExp(secret, 'u'));
  assert.match(result, /x-vercel-protection-bypass=\[redacted\]/u);
});
test('confirmation retries provider mapping lag and returns the exact target', async () => {
  const waits = [];
  const snapshots = [
    { deploymentHostname: 'interdomestik-stale-ecohub.vercel.app', commitSha: 'b'.repeat(40) },
    { deploymentHostname: HOST, commitSha: COMMIT },
  ];
  const result = await confirmStagingAliasTarget({
    deploymentHostname: HOST,
    expectedCommitSha: COMMIT,
    env: { ...ENV, STAGING_ALIAS_CONFIRM_ATTEMPTS: '2', STAGING_ALIAS_RETRY_MS: '1' },
    snapshotImpl: () => snapshots.shift(),
    healthImpl: () => {},
    waitImpl: ms => waits.push(ms),
  });
  assert.deepEqual(result, { deploymentHostname: HOST, commitSha: COMMIT });
  assert.deepEqual(waits, [1]);
});
test('confirmation fails closed with bounded public mapping evidence', async () => {
  const staleHost = 'interdomestik-stale-ecohub.vercel.app';
  const staleCommit = 'b'.repeat(40);
  await assert.rejects(
    confirmStagingAliasTarget({
      deploymentHostname: HOST,
      expectedCommitSha: COMMIT,
      env: { ...ENV, STAGING_ALIAS_CONFIRM_ATTEMPTS: '1' },
      snapshotImpl: () => ({ deploymentHostname: staleHost, commitSha: staleCommit }),
    }),
    error => {
      assert.match(error.message, new RegExp(`${staleHost} ${staleCommit}`, 'u'));
      assert.doesNotMatch(error.message, new RegExp(ENV.VERCEL_TOKEN, 'u'));
      return true;
    }
  );
});
test('restore assigns only the canonical alias and verifies the exact preimage commit', async () => {
  const fixture = restoreFixture();
  await restoreStagingAlias(fixture.options);
  assert.deepEqual(fixture.calls, [DIRECT_HEALTH, ALIAS_MOVE, CANONICAL_HEALTH]);
});
for (const [name, failOnHealth, expectedCalls] of [
  ['never moves the alias when direct preimage health fails', 1, [DIRECT_HEALTH]],
  [
    'keeps a post-move canonical mismatch hard red',
    2,
    [DIRECT_HEALTH, ALIAS_MOVE, CANONICAL_HEALTH],
  ],
]) {
  test(`restore ${name}`, async () => {
    const fixture = restoreFixture(failOnHealth);
    await assert.rejects(restoreStagingAlias(fixture.options), /provenance mismatch/u);
    assert.deepEqual(fixture.calls, expectedCalls);
  });
}

test('snapshot preserves owned immutable identity even when the old runtime is unhealthy', async () => {
  const fixture = snapshotFetch();
  const result = await snapshotStagingAlias({
    env: ENV,
    fetchImpl: fixture.fetchImpl,
    attestationImpl,
    healthImpl: () => {
      throw new Error('Health endpoint returned 503');
    },
  });
  assert.equal(result.deploymentHostname, HOST);
  assert.equal(result.commitSha, COMMIT);
  assert.equal(result.previousHealth.status, 'unavailable');
});

test('snapshot rejects malformed or non-staging metadata and conflicting runtime identity', async () => {
  for (const metadata of [
    {},
    { ...METADATA, environment: 'production' },
    { ...METADATA, commitSha: 'bad' },
    { ...METADATA, sourceImageDigest: 'mutable' },
    { ...METADATA, vercelOutputDigest: undefined },
  ]) {
    const fixture = snapshotFetch();
    await assert.rejects(
      snapshotStagingAlias({
        env: ENV,
        fetchImpl: fixture.fetchImpl,
        attestationImpl: () => JSON.stringify(metadata),
        healthImpl: () => {
          throw new Error('503');
        },
      }),
      /Invalid immutable staging release metadata/u
    );
  }
  const fixture = snapshotFetch();
  await assert.rejects(
    snapshotStagingAlias({
      env: ENV,
      fetchImpl: fixture.fetchImpl,
      attestationImpl,
      healthImpl: () => JSON.stringify({ build: { commitSha: 'b'.repeat(40) } }),
    }),
    /commit mismatch/u
  );
});
