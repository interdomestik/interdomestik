import { cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildScopeReceipt, classifyScope } from './cd-nondeploy-guard.mjs';
import { preparationDispatch, REF, REPOSITORY, WORKFLOW } from './release-artifact/dispatch.mjs';
import { encode, sha256 } from './release-identity/entry.mjs';

export function groupedHealth(workspace, image) {
  const output = join(workspace, 'output');
  const api = join(output, 'functions/api');
  const evidence = join(workspace, 'evidence');
  mkdirSync(api, { recursive: true });
  mkdirSync(evidence);
  cpSync(image, join(api, 'index.func'), { recursive: true });
  return { output, evidence, link: join(api, 'health.func') };
}

export function buildCliEnv(workspace, receipt, profile, stamp) {
  const env = {
    RUNNER_TEMP: workspace,
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_SERVER_URL: 'https://github.com',
    GITHUB_REPOSITORY: REPOSITORY,
    GITHUB_WORKFLOW_REF: `${REPOSITORY}/${WORKFLOW}@${REF}`,
    GITHUB_WORKFLOW_SHA: receipt.sha,
    GITHUB_REF: REF,
    GITHUB_SHA: receipt.sha,
    GITHUB_RUN_ID: String(receipt.runId),
    GITHUB_RUN_ATTEMPT: '1',
    CD_TARGET: 'prepare-staging',
    CD_PREPARATION_SHA: receipt.sha,
    RELEASE_ENVIRONMENT: 'staging',
    RELEASE_CONFIG: encode(profile).toString('utf8'),
    RELEASE_CONFIG_SHA256: stamp.configSha256,
  };
  const identity = {
    ...receipt,
    eventName: 'workflow_dispatch',
    ref: REF,
    before: receipt.sha,
    after: receipt.sha,
  };
  const decision = classifyScope({
    ...identity,
    preparation: preparationDispatch(env, receipt.sha),
  });
  const scope = buildScopeReceipt({ ...identity, decision, manifestSha256: null });
  const raw = JSON.stringify(scope);
  return {
    ...env,
    RELEASE_SCOPE_RECEIPT: raw,
    RELEASE_SCOPE_SHA256: sha256(`${raw}\n`),
    RELEASE_APPROVED_SHA: receipt.sha,
    RELEASE_APPROVED_RUN_ID: String(receipt.runId),
    RELEASE_APPROVED_ATTEMPT: String(receipt.runAttempt),
    RELEASE_BUILD_ID: stamp.buildId,
    RELEASE_IMAGE_DIGEST: `sha256:${'d'.repeat(64)}`,
  };
}
