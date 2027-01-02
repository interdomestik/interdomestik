import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { aliasStagingDeployment } from './vercel-staging-alias-state.mjs';
import { alias, hosts } from './configure-vercel-rollback-provider.test-fixture.mjs';

const configure = fileURLToPath(new URL('./configure-vercel-gate-url.mjs', import.meta.url));
const providerFixture = new URL(
  './configure-vercel-rollback-provider.test-fixture.mjs',
  import.meta.url
);
const candidateSha = 'b'.repeat(40);
const preimage = {
  version: 1,
  alias,
  deploymentHostname: hosts.a,
  commitSha: 'a'.repeat(40),
  aliasMoved: true,
  runId: '13',
  candidateHostname: hosts.b,
  candidateSha,
  movement: 'moved',
};
function fixture(t, live, options = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'ordinary-cd-proof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const provider = path.join(dir, 'provider.mjs');
  const state = path.join(dir, 'provider.json');
  const receipt = path.join(dir, 'preimage.json');
  const outcome = path.join(dir, 'rollback.json');
  copyFileSync(providerFixture, provider);
  writeFileSync(state, JSON.stringify({ live, writes: [], ...options }));
  writeFileSync(
    path.join(dir, 'curl'),
    `#!/bin/bash\nexec "${process.execPath}" "${provider}" --fixture-health "${'${@: -1}'}"\n`,
    { mode: 0o700 }
  );
  const load = file => JSON.parse(readFileSync(file, 'utf8'));
  return {
    provider: () => load(state),
    receipt: () => load(receipt),
    outcome: () => load(outcome),
    put: value => writeFileSync(receipt, JSON.stringify(value)),
    run(command, overrides) {
      const args = command === 'deploy' ? [`https://${hosts.b}`, hosts.b] : [command];
      const result = spawnSync(process.execPath, ['--import', provider, configure, ...args], {
        encoding: 'utf8',
        timeout: 5000,
        env: {
          PATH: dir,
          TEST_PROVIDER_STATE: '1',
          GITHUB_RUN_ID: '13',
          GITHUB_RUN_ATTEMPT: '1',
          GITHUB_SHA: candidateSha,
          COMMIT_SHA: candidateSha,
          DEPLOY_ENVIRONMENT: 'staging',
          VERCEL_TOKEN: command === 'guard' ? '' : 'fixture',
          VERCEL_ORG_ID: 'team_ordinary',
          VERCEL_PROJECT_ID: 'prj_ordinary',
          STAGING_ALIAS_ATTEMPTS: '2',
          STAGING_ALIAS_CONFIRM_ATTEMPTS: '1',
          STAGING_ALIAS_RETRY_MS: '1',
          VERCEL_HEALTH_MAX_ATTEMPTS: '1',
          STAGING_PREIMAGE_RECEIPT_PATH: receipt,
          STAGING_ROLLBACK_RECEIPT_PATH: outcome,
          ...overrides,
        },
      });
      assert.ifError(result.error);
      return result;
    },
  };
}
for (const { live, outcome, writes } of [
  { live: 'a', outcome: 'not-required', writes: [] },
  { live: 'b', outcome: 'restored', writes: [{ id: 'a', movement: 'moved' }] },
  { live: 'c', outcome: 'superseded', writes: [] },
]) {
  test(`attempt one reconciles live ${live.toUpperCase()} as ${outcome}`, t => {
    const f = fixture(t, live);
    f.put(preimage);
    assert.equal(f.run('restore').status, 0);
    assert.deepEqual(f.provider().writes, writes);
    assert.equal(f.outcome().outcome, outcome);
  });
}
test('the restore entry uses runner credentials even when a receipt includes env', t => {
  const f = fixture(t, 'b');
  f.put({
    ...preimage,
    env: {
      GITHUB_RUN_ATTEMPT: '1',
      VERCEL_TOKEN: 'receipt-token',
      VERCEL_ORG_ID: 'team_ordinary',
      VERCEL_PROJECT_ID: 'prj_other',
    },
  });
  const result = f.run('restore');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(f.provider().writes, [{ id: 'a', movement: 'moved' }]);
  assert.equal(f.outcome().outcome, 'restored');
});
test('the restore retry rereads provider state and preserves C', t => {
  const f = fixture(t, 'b', { driftOnRetry: true });
  f.put(preimage);
  assert.equal(f.run('restore').status, 0);
  assert.deepEqual(f.provider().writes, [{ id: 'a', movement: 'moved' }]);
  assert.equal(f.provider().live, 'c');
  assert.equal(f.outcome().outcome, 'superseded');
});
test('a failed live lookup records failure and never posts', t => {
  const f = fixture(t, 'b', { lookupFails: true });
  f.put(preimage);
  assert.equal(f.run('restore').status, 1);
  assert.deepEqual(f.provider().writes, []);
  assert.equal(f.outcome().outcome, 'failed');
});
test('a lost forward POST answer reconciles B from the pending receipt without retrying the POST', t => {
  const f = fixture(t, 'a', { lostReply: true });
  const deploy = f.run('deploy');
  assert.equal(deploy.status, 1);
  assert.match(deploy.stderr, /POST response lost/u);
  assert.doesNotMatch(deploy.stdout, /alias_moved/u);
  assert.equal(f.provider().live, 'b');
  assert.deepEqual(
    f.provider().writes.map(write => write.id),
    ['b']
  );
  assert.match(f.run('guard').stdout, /should_restore=true/u);
  assert.equal(f.receipt().movement, 'assigning');
  assert.equal(f.receipt().aliasMoved, false);
  assert.equal(f.run('restore').status, 0);
  assert.deepEqual(f.provider().writes, [
    { id: 'b', movement: 'assigning' },
    { id: 'a', movement: 'assigning' },
  ]);
  assert.equal(f.provider().live, 'a');
  assert.equal(f.outcome().outcome, 'restored');
});
test('missing preimage with unconfirmed movement reports uncertainty and issues no write', t => {
  const f = fixture(t, 'b');
  const result = f.run('guard');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /should_restore=false/u);
  assert.equal(f.outcome().outcome, 'not-required');
  assert.equal(f.provider().live, 'b');
  assert.deepEqual(f.provider().writes, []);
  assert.match(result.stderr, /Verify provider state before a fresh dispatch\./u);
  assert.equal(f.run('guard', { STAGING_ALIAS_MOVED_SIGNAL: 'true' }).status, 1);
  assert.equal(f.outcome().outcome, 'failed');
});
for (const command of ['guard', 'restore', 'deploy']) {
  test(`direct ${command} refuses attempt two before preimage lookup or provider write`, t => {
    const f = fixture(t, 'b');
    f.put(preimage);
    const result = f.run(command, { GITHUB_RUN_ATTEMPT: '2' });
    assert.deepEqual(f.provider().writes, []);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Fresh CD dispatch required/u);
  });
}
test('old, foreign and inexact receipts refuse reconciliation before provider writes', t => {
  const f = fixture(t, 'b');
  for (const change of [
    {
      movement: undefined,
      runId: undefined,
      candidateHostname: undefined,
      candidateSha: undefined,
    },
    { runId: '12' },
    { candidateSha: 'c'.repeat(40) },
    { candidateHostname: `https://${hosts.b}` },
    { candidateHostname: hosts.b.toUpperCase() },
    { candidateHostname: 'interdomestik-web.ecohub.vercel.app' },
  ]) {
    f.put({ ...preimage, ...change });
    for (const command of ['guard', 'restore']) {
      const result = f.run(command);
      assert.equal(result.status, 1);
      assert.match(result.stderr, /invalid staging alias preimage receipt/u);
    }
    assert.deepEqual(f.provider().writes, []);
  }
});

test('ordinary POST checks the attempt again after a retryable response', async () => {
  const env = {
    VERCEL_TOKEN: 'fixture',
    VERCEL_PROJECT_ID: 'prj_ordinary',
    GITHUB_RUN_ATTEMPT: '1',
    STAGING_ALIAS_ATTEMPTS: '2',
  };
  const signals = [];
  const posting = aliasStagingDeployment(
    hosts.b,
    alias,
    env,
    (_url, init) => {
      signals.push(init.signal);
      return new Response('deployment not READY', { status: 400 });
    },
    () => {
      env.GITHUB_RUN_ATTEMPT = '2';
    }
  );
  await assert.rejects(posting, /Fresh CD dispatch required/u);
  assert.equal(signals.length, 1);
  assert.ok(signals[0] instanceof AbortSignal);
});
