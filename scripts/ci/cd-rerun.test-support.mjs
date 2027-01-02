import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { previewMode } from './vercel-staging-preview-bootstrap.mjs';

const digest = 'a'.repeat(64);
const sha = 'a'.repeat(40);
const buildNames = ['build-staging', 'build-production'];
const deployNames = ['deploy-staging', 'deploy-production'];
const actionPath = './.github/actions/trigger-digest-verified-deploy';
const fakeNode = `
node() {
  case "$1" in
    */hash-vercel-output.mjs) echo "${digest}" ;;
    */run-vercel-deploy-with-timeout.mjs) echo 'PROVIDER WRITE' >&2; echo 'https://candidate.vercel.app' ;;
    */fetch-vercel-attestation.mjs|*/verify-vercel-attestation.mjs|*/configure-vercel-gate-url.mjs) : ;;
    *) exit 91 ;;
  esac
}
`;
function bash(script, env) {
  const result = spawnSync('/bin/bash', ['-c', script], { env, encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

export function testCdReruns(test, cd, action) {
  test('preimage is uploaded before checks and atomically confirms alias movement', () => {
    const steps = cd.jobs['deploy-staging'].steps;
    const rollback = cd.jobs['rollback-staging-alias'];
    const findStep = (items, name) => items.find(step => step?.name === name);
    const stepIndex = (items, name) => items.findIndex(step => step?.name === name);
    const upload = findStep(steps, 'Upload staging alias preimage receipt');
    const download = findStep(rollback.steps, 'Download staging alias preimage receipt');
    const deployReceipt = cd.jobs['deploy-staging'].env.STAGING_PREIMAGE_RECEIPT_PATH;
    const downloadedReceipt = `${download.with.path}/${path.posix.basename(deployReceipt)}`;
    const deployIndex = stepIndex(steps, 'Deploy Staging to Vercel');
    const uploadIndex = stepIndex(steps, upload.name);
    const healthIndex = stepIndex(steps, 'Verify Staging Health and Provenance');
    assert.ok(deployIndex < uploadIndex && uploadIndex < healthIndex);
    assert.equal(upload.with.name, download.with.name);
    assert.equal(upload.with.name, 'staging-alias-preimage-${{ github.run_id }}');
    assert.equal(upload.with.overwrite, undefined);
    assert.equal(upload.with.path, '${{ env.STAGING_PREIMAGE_RECEIPT_PATH }}');
    assert.equal(rollback.env.STAGING_PREIMAGE_RECEIPT_PATH, downloadedReceipt);
    assert.match(upload.if, /always\(\)/u);
    assert.doesNotMatch(upload.if, /alias_moved/u);
    assert.equal(upload.with['if-no-files-found'], 'ignore');
    const configure = readFileSync(
      new URL('./configure-vercel-gate-url.mjs', import.meta.url),
      'utf8'
    );
    const snapshot = configure.indexOf('aliasMoved: false');
    const assignment = configure.indexOf('await aliasStagingDeployment', snapshot);
    const moved = configure.indexOf('aliasMoved: true', assignment);
    const confirmation = configure.indexOf('await state.confirmStagingAliasTarget', moved);
    assert.ok(snapshot < assignment && assignment < moved && moved < confirmation);
  });

  const validate = action.runs.steps.find(step => step.name === 'Validate Vercel configuration');
  const deploy = action.runs.steps.find(step => step.name === 'Deploy Vercel artifact');
  const env = {
    GITHUB_RUN_ATTEMPT: '2',
    COMMIT_SHA: sha,
    ATTESTED_IMAGE_DIGEST: `sha256:${digest}`,
    VERCEL_OUTPUT_DIGEST: digest,
    GITHUB_OUTPUT: '/dev/null',
    VERCEL_TOKEN: 'fixture',
    VERCEL_ORG_ID: 'fixture',
    VERCEL_PROJECT_ID: 'fixture',
    ENABLE_VERCEL_DEPLOYMENTS: '1',
  };
  function rollbackRuns(attempt, deployResult = 'success', e2eResult = 'failure') {
    const freshAttempt = '1';
    const failure = 'failure';
    // Pin the full predicate before checking the cases with successful ordinary scope.
    const condition = [
      '${{ always()',
      '!cancelled()',
      `github.run_attempt == '${freshAttempt}'`,
      "needs.scope.result == 'success'",
      "needs.scope.outputs.deploy == 'true'",
      "needs.scope.outputs.bootstrap == 'false'",
      "needs.scope.outputs.repeat != 'candidate-only'",
      `(needs.deploy-staging.result == '${failure}' || needs.e2e-staging.result == '${failure}') }}`,
    ].join(' && ');
    assert.equal(cd.jobs['rollback-staging-alias'].if, condition);
    return attempt === freshAttempt && (deployResult === failure || e2eResult === failure);
  }
  function reachesImageBuild(name, attempt = '2') {
    const first = cd.jobs[name].steps[0];
    if (!first.run) return true;
    assert.equal(first.shell, 'bash');
    return bash(first.run, { ...env, GITHUB_RUN_ATTEMPT: attempt }).status === 0;
  }
  function actionStep(step, name, attempt = '2') {
    const call = cd.jobs[name].steps.find(item => item.uses === actionPath);
    assert.ok(call, name);
    return bash(`${fakeNode}\n${step.run}`, {
      ...env,
      GITHUB_RUN_ATTEMPT: attempt,
      DEPLOY_ENVIRONMENT: call.with.environment,
      DEPLOY_PRODUCTION: call.with.production,
    });
  }
  function refusesDeploy(name) {
    assert.equal(action.runs.steps[0], validate);
    for (const step of [validate, deploy]) {
      const result = actionStep(step, name);
      assert.deepEqual([result.status, /PROVIDER WRITE/u.test(result.stderr)], [1, false], name);
      assert.match(result.stdout + result.stderr, /Fresh CD dispatch required/u);
    }
    assert.match(actionStep(deploy, name, '1').stderr, /PROVIDER WRITE/u);
  }
  test('a full CD rerun cannot publish a delivery image, deploy or restore', () => {
    const actual = buildNames.map(name => reachesImageBuild(name));
    actual.push(
      ...deployNames.map(name => /PROVIDER WRITE/u.test(actionStep(deploy, name).stderr)),
      rollbackRuns('2', 'failure', 'skipped')
    );
    assert.deepEqual(actual, [false, false, false, false, false]);
  });
  for (const job of buildNames) {
    test(`partial ${job} rerun stops before checkout and publishing`, () => {
      assert.equal(reachesImageBuild(job), false);
      assert.equal(reachesImageBuild(job, ''), false);
      assert.equal(reachesImageBuild(job, '1'), true);
      assert.equal(cd.jobs[job].steps[0].name, 'Require fresh CD dispatch');
    });
  }
  for (const job of deployNames) {
    test(`partial ${job} rerun refuses at both shared-action boundaries`, () => refusesDeploy(job));
  }
  test('partial rollback rerun with carried failure cannot download a preimage', () => {
    assert.equal(rollbackRuns('2', 'failure', 'skipped'), false);
    assert.equal(rollbackRuns('1', 'failure', 'skipped'), true);
  });
  test('partial e2e-staging failure after a passed delivery cannot restore the old alias', () => {
    assert.equal(rollbackRuns('2'), false);
    assert.equal(rollbackRuns('1'), true);
  });
  test('the remaining partial jobs classify, prepare or verify without ordinary delivery authority', () => {
    const nonDelivery = [
      'scope',
      'prepare-release',
      'verify-prepared-release',
      'production-evidence',
      'verify-production',
    ];
    const allJobs = [
      ...nonDelivery,
      ...buildNames,
      ...deployNames,
      'bootstrap-staging-preview',
      'e2e-staging',
      'rollback-staging-alias',
    ];
    const compareJobNames = (left, right) => left.localeCompare(right, 'en');
    assert.deepEqual(Object.keys(cd.jobs).sort(compareJobNames), allJobs.toSorted(compareJobNames));
    for (const job of nonDelivery.concat('e2e-staging')) {
      for (const step of cd.jobs[job].steps) {
        assert.ok(![actionPath, './.github/actions/build-attested-image'].includes(step.uses), job);
        assert.doesNotMatch(step.run ?? '', /configure-vercel-gate-url|run-vercel-deploy/u, job);
      }
    }
    assert.equal(
      cd.jobs['bootstrap-staging-preview'].uses,
      './.github/workflows/cd-staging-preview.yml'
    );
    assert.throws(
      () =>
        previewMode({
          ...env,
          CD_TARGET: 'staging-preview-bootstrap',
          GITHUB_EVENT_NAME: 'workflow_dispatch',
          GITHUB_REF: 'refs/heads/main',
          GITHUB_REPOSITORY: 'interdomestik/interdomestik',
          GITHUB_SHA: sha,
          CD_STAGING_PREVIEW_SHA: sha,
        }),
      /staging-preview-dispatch-refused/u
    );
  });
}
