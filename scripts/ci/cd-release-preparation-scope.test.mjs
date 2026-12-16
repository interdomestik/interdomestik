import assert from 'node:assert/strict';
import test from 'node:test';
import { buildScopeReceipt, classifyScope, assertNoCompetingRuns } from './cd-nondeploy-guard.mjs';
import {
  assertApproval,
  preparationDispatch,
  preparationReceipt,
  REPOSITORY,
  REF,
  WORKFLOW,
} from './release-artifact/dispatch.mjs';
import { sha256 } from './release-identity/entry.mjs';

const sha = 'a'.repeat(40);
const env = {
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_SERVER_URL: 'https://github.com',
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_WORKFLOW_REF: `${REPOSITORY}/${WORKFLOW}@${REF}`,
  GITHUB_WORKFLOW_SHA: sha,
  GITHUB_REF: REF,
  GITHUB_SHA: sha,
  GITHUB_RUN_ID: '1234',
  GITHUB_RUN_ATTEMPT: '1',
  CD_TARGET: 'prepare-staging',
  CD_PREPARATION_SHA: sha,
  RELEASE_ENVIRONMENT: 'staging',
  RELEASE_APPROVED_SHA: sha,
  RELEASE_APPROVED_RUN_ID: '1234',
  RELEASE_APPROVED_ATTEMPT: '1',
};
const run = {
  id: 1234,
  run_attempt: 1,
  head_sha: sha,
  path: WORKFLOW,
  status: 'in_progress',
  repository: { full_name: REPOSITORY },
  head_repository: { full_name: REPOSITORY },
  head_branch: 'main',
  event: 'workflow_dispatch',
};

test('a scoped fresh dispatch seals the operation, environment, SHA, run and attempt', () => {
  for (const environment of ['staging', 'production']) {
    const scoped = {
      ...env,
      CD_TARGET: `prepare-${environment}`,
      RELEASE_ENVIRONMENT: environment,
    };
    const preparation = preparationDispatch(scoped, sha, run);
    const identity = {
      eventName: 'workflow_dispatch',
      ref: REF,
      before: sha,
      after: sha,
      sha,
      runId: 1234,
      runAttempt: 1,
    };
    const decision = classifyScope({ ...identity, preparation });
    assert.equal(decision.deploy, false);
    const receipt = buildScopeReceipt({ ...identity, decision, manifestSha256: null });
    const raw = JSON.stringify(receipt);
    const producer = {
      ...scoped,
      RELEASE_SCOPE_RECEIPT: raw,
      RELEASE_SCOPE_SHA256: sha256(`${raw}\n`),
    };
    assert.deepEqual({ ...preparationReceipt(producer, sha) }, receipt);
    assert.doesNotThrow(() => assertApproval(receipt, producer));
    assert.throws(
      () => preparationReceipt({ ...producer, GITHUB_RUN_ATTEMPT: '2' }, sha),
      /PREPARATION_SCOPE_REFUSED/u
    );
    assert.throws(
      () => preparationReceipt({ ...producer, RELEASE_SCOPE_SHA256: '0'.repeat(64) }, sha),
      /PREPARATION_SCOPE_REFUSED/u
    );
    assert.throws(
      () => assertApproval(receipt, { ...producer, RELEASE_APPROVED_RUN_ID: '9999' }),
      /APPROVAL_REFUSED/u
    );
  }
});

test('scope refuses invalid dispatches, parallel runs and changes to artifact controls', () => {
  for (const patch of [
    { GITHUB_REPOSITORY: 'other/repo' },
    { GITHUB_WORKFLOW_REF: 'other.yml' },
    { GITHUB_REF: 'refs/heads/other' },
    { GITHUB_EVENT_NAME: 'push' },
    { CD_PREPARATION_SHA: 'b'.repeat(40) },
    { GITHUB_WORKFLOW_SHA: 'b'.repeat(40) },
    { CD_TARGET: 'prepare-other' },
    { CD_TARGET: 'staging' },
    { CD_STAGING_PREVIEW_SHA: sha },
    { GITHUB_RUN_ATTEMPT: '2' },
  ]) {
    assert.throws(
      () => preparationDispatch({ ...env, ...patch }, sha, run),
      /PREPARATION_SCOPE_REFUSED/u
    );
  }
  assert.throws(
    () => preparationDispatch(env, sha, { ...run, path: 'other' }),
    /PREPARATION_SCOPE_REFUSED/u
  );
  assert.throws(() => preparationDispatch(env, 'b'.repeat(40), run), /PREPARATION_SCOPE_REFUSED/u);
  assert.throws(
    () =>
      assertNoCompetingRuns({
        runs: [run, { ...run, id: 1235 }],
        currentRun: run,
        runId: 1234,
        runAttempt: 1,
        sha,
      }),
    /competing nonterminal run/u
  );
  const artifactControl = 'scripts/ci/release-artifact/dispatch.mjs';
  assert.throws(
    () =>
      classifyScope({
        eventName: 'push',
        ref: REF,
        manifest: { version: 1, nonDeployPaths: [artifactControl] },
        changedFiles: [artifactControl],
      }),
    { message: `CD non-deploy guard: control path changed: ${artifactControl}` }
  );
});

test('ordinary manual dispatches and preview bootstrap retain the release decision', () => {
  for (const target of ['staging', 'production', 'staging-preview-bootstrap']) {
    assert.equal(
      preparationDispatch({ ...env, CD_PREPARATION_SHA: '', CD_TARGET: target }, sha),
      null
    );
    assert.equal(classifyScope({ eventName: 'workflow_dispatch', ref: REF }).deploy, true);
  }
  assert.equal(classifyScope({ eventName: 'push', ref: 'refs/tags/v1' }).deploy, true);
});
