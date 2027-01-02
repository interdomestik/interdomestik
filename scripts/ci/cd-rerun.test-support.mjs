import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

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
    const condition = cd.jobs['rollback-staging-alias'].if.slice(3, -2);
    const expression = condition.replaceAll(/needs\.([a-z0-9-]+)\.result/gu, 'needs["$1"].result');
    return vm.runInNewContext(expression, {
      always: () => true,
      cancelled: () => false,
      github: { run_attempt: attempt },
      needs: {
        scope: { result: 'success', outputs: { deploy: 'true', bootstrap: 'false', repeat: '' } },
        'deploy-staging': { result: deployResult },
        'e2e-staging': { result: e2eResult },
      },
    });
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
      ...deployNames.map(name => /PROVIDER WRITE/u.test(actionStep(deploy, name).stderr))
    );
    actual.push(rollbackRuns('2', 'failure', 'skipped'));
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
    assert.deepEqual(Object.keys(cd.jobs).sort(), allJobs.sort());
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
