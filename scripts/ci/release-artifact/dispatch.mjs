import { execFileSync } from 'node:child_process';
import { COMMIT, matches } from '../migration-phase/proof.mjs';
import { sha256 } from '../release-identity/entry.mjs';
import { check, exact, positive } from '../release-identity/schema.mjs';
import { parseBytes } from '../release-identity/strict-json.mjs';

export const REPOSITORY = 'interdomestik/interdomestik';
export const WORKFLOW = '.github/workflows/cd.yml';
export const REF = 'refs/heads/main';
const PREPARATION = 'PREPARATION_SCOPE_REFUSED';
const TARGETS = { 'prepare-staging': 'staging', 'prepare-production': 'production' };

export function preparationDispatch(env, checkout, currentRun) {
  const release = Object.hasOwn(TARGETS, env.CD_TARGET);
  if (!release) {
    check(!env.CD_PREPARATION_SHA, PREPARATION);
    check(
      ['', 'staging', 'production', 'staging-preview-bootstrap'].includes(env.CD_TARGET ?? ''),
      PREPARATION
    );
    return null;
  }
  check(
    env.GITHUB_EVENT_NAME === 'workflow_dispatch' &&
      env.GITHUB_SERVER_URL === 'https://github.com' &&
      env.GITHUB_REPOSITORY === REPOSITORY &&
      env.GITHUB_WORKFLOW_REF === `${REPOSITORY}/${WORKFLOW}@${REF}` &&
      env.GITHUB_REF === REF &&
      env.GITHUB_RUN_ATTEMPT === '1' &&
      /^[1-9]\d*$/u.test(env.GITHUB_RUN_ID ?? '') &&
      positive(Number(env.GITHUB_RUN_ID)) &&
      !env.CD_STAGING_PREVIEW_SHA &&
      matches(COMMIT, checkout) &&
      [env.GITHUB_SHA, env.CD_PREPARATION_SHA, env.GITHUB_WORKFLOW_SHA].every(
        value => value === checkout
      ),
    PREPARATION
  );
  if (currentRun) {
    assertCurrentPreparation(currentRun, Number(env.GITHUB_RUN_ID), checkout);
  }
  return { operation: 'prepare', environment: TARGETS[env.CD_TARGET], workflowSha: checkout };
}

export function assertCurrentPreparation(run, runId, sha) {
  check(
    run.id === runId &&
      run.run_attempt === 1 &&
      run.head_sha === sha &&
      run.path === WORKFLOW &&
      run.event === 'workflow_dispatch' &&
      run.head_branch === 'main' &&
      run.repository?.full_name === REPOSITORY &&
      run.head_repository?.full_name === REPOSITORY &&
      run.status === 'in_progress',
    PREPARATION
  );
}

export function checkedSha(root = process.cwd()) {
  return execFileSync('/usr/bin/git', ['rev-parse', '--verify', 'HEAD'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).trim();
}

export function preparationReceipt(env, checkout = checkedSha()) {
  const decision = preparationDispatch(env, checkout);
  check(decision && decision.environment === env.RELEASE_ENVIRONMENT, PREPARATION);
  const raw = Buffer.from(`${env.RELEASE_SCOPE_RECEIPT ?? ''}\n`);
  check(sha256(raw) === env.RELEASE_SCOPE_SHA256, PREPARATION);
  const receipt = parseBytes(raw, 'SCOPE_RECEIPT');
  exact(
    receipt,
    [
      'version',
      'eventName',
      'ref',
      'before',
      'after',
      'sha',
      'runId',
      'runAttempt',
      'deploy',
      'reason',
      'changedFiles',
      'manifestSha256',
      'operation',
      'environment',
      'workflowSha',
    ],
    PREPARATION
  );
  check(
    receipt.version === 1 &&
      receipt.eventName === 'workflow_dispatch' &&
      receipt.ref === REF &&
      [receipt.before, receipt.after, receipt.sha, receipt.workflowSha].every(
        value => value === checkout
      ) &&
      receipt.runId === Number(env.GITHUB_RUN_ID) &&
      receipt.runAttempt === 1 &&
      receipt.deploy === false &&
      receipt.reason === 'release_preparation' &&
      Array.isArray(receipt.changedFiles) &&
      receipt.changedFiles.length === 0 &&
      receipt.manifestSha256 === null &&
      receipt.operation === decision.operation &&
      receipt.environment === decision.environment,
    PREPARATION
  );
  return receipt;
}

export function assertApproval(receipt, env) {
  check(
    env.RELEASE_APPROVED_SHA === receipt.sha &&
      env.RELEASE_APPROVED_RUN_ID === String(receipt.runId) &&
      env.RELEASE_APPROVED_ATTEMPT === String(receipt.runAttempt),
    'APPROVAL_REFUSED'
  );
}
