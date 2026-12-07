#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import {
  assertCurrentMerge,
  M4_DELIVERY_WORKFLOW,
  M4_HOSTED_REPOSITORY,
  M4_HOSTED_STEPS,
  M4_HOSTED_WORKFLOW,
  requireCheckRun,
  requireDeliverySnapshot,
  selectDeliveryCheck,
  selectJobSteps,
  selectRun,
} from './m4-hosted-jobs.mjs';
import { addedUnitCandidates } from './m4-hosted-path-evidence.mjs';
import { proveHostedUnitFiles } from './m4-hosted-unit-evidence.mjs';

const SHA = /^[a-f0-9]{40}$/u;
const gitEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
);
Object.assign(gitEnv, { GIT_NO_REPLACE_OBJECTS: '1', GIT_TERMINAL_PROMPT: '0' });

function exec(file, args, options = {}) {
  return execFileSync(file, args, {
    timeout: 25_000,
    maxBuffer: 8 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    ...options,
  });
}

function gitBytes(root, ...args) {
  return exec('git', ['-C', root, ...args], { env: gitEnv });
}

function git(root, ...args) {
  return gitBytes(root, ...args).toString();
}

function api(route, options = []) {
  return JSON.parse(
    exec('gh', [
      'api',
      '--hostname',
      'github.com',
      `repos/${M4_HOSTED_REPOSITORY}/${route}`,
      ...options,
    ])
  );
}

function pages(route, key) {
  const response = api(route, ['--paginate', '--slurp']);
  if (
    !Array.isArray(response) ||
    !response.length ||
    response.some(page => !Array.isArray(page?.[key]))
  ) {
    throw new Error('GitHub Actions pages are incomplete');
  }
  const items = response.flatMap(page => page[key]);
  if (response[0].total_count !== items.length)
    throw new Error('GitHub Actions results are incomplete');
  return items;
}

function currentMerge(root, expected) {
  const ref = `refs/pull/${expected.pr}/merge`;
  const refs = new Map(
    git(root, 'ls-remote', '--exit-code', 'origin', 'refs/heads/main', ref)
      .trim()
      .split('\n')
      .map(line => line.split('\t').reverse())
  );
  if (
    refs.size !== 2 ||
    refs.get('refs/heads/main') !== expected.baseSha ||
    !SHA.test(refs.get(ref))
  ) {
    throw new Error('remote main or pull merge ref changed');
  }
  const tuple = { ...expected, mergeSha: refs.get(ref) };
  assertCurrentMerge(
    api(`pulls/${tuple.pr}`),
    api(`git/commits/${tuple.mergeSha}`),
    api(`git/commits/${tuple.headSha}`),
    tuple
  );
  return tuple;
}

function assertEligible(root, expected) {
  const { headSha, baseSha, treeSha } = expected;
  if (![headSha, baseSha, treeSha].every(sha => SHA.test(sha)))
    throw new Error('invalid Git reference');
  const origin = git(root, 'config', '--get', 'remote.origin.url').trim();
  if (
    !/^(?:https:\/\/github\.com\/|git@github\.com:)interdomestik\/interdomestik(?:\.git)?$/u.test(
      origin
    )
  ) {
    throw new Error('repository origin is not the approved GitHub repository');
  }
  if (git(root, 'rev-parse', `${headSha}^{tree}`).trim() !== treeSha)
    throw new Error('local M4 tree differs');
  git(root, 'merge-base', '--is-ancestor', baseSha, headSha);
}

function rawDiff(root, before, after) {
  return gitBytes(
    root,
    'diff',
    '--raw',
    '-z',
    '--no-abbrev',
    '--no-ext-diff',
    '--no-textconv',
    '--no-relative',
    '--find-renames=50%',
    '--find-copies=50%',
    '--find-copies-harder',
    '-l0',
    before,
    after,
    '--'
  );
}

function changedUnitFiles(root, { baseSha, headSha, treeSha }) {
  const mergeBase = git(root, 'merge-base', '--all', baseSha, headSha).trim();
  if (mergeBase !== baseSha) throw new Error('local M4 merge base differs');
  const candidates = addedUnitCandidates(
    rawDiff(root, mergeBase, headSha),
    rawDiff(root, baseSha, treeSha)
  );
  if (!candidates)
    throw new Error('PR changes protected execution paths or has invalid raw diff evidence');
  return candidates;
}

function verifiedUnitFiles(root, unitFiles, jobs, receipts) {
  if (!unitFiles.length) return [];
  const proof = receipts.find(receipt => receipt.job === 'unit');
  const acceptedStep = proof.steps.find(step => step.name === 'Coverage Gate');
  const job = jobs.find(job => job.id === proof.jobId);
  const step = job.steps.find(value => value.number === acceptedStep.number);
  const log = exec('gh', [
    'api',
    '--hostname',
    'github.com',
    `repos/${M4_HOSTED_REPOSITORY}/actions/jobs/${proof.jobId}/logs`,
  ]).toString();
  return proveHostedUnitFiles(unitFiles, step, log, blob => git(root, 'cat-file', 'blob', blob));
}

function verifiedDelivery(tuple) {
  const route = `commits/${tuple.headSha}/check-runs?check_name=delivery-gate&filter=latest&per_page=100`;
  const { check, runId } = selectDeliveryCheck(pages(route, 'check_runs'), tuple.headSha);
  const workflow = api('actions/workflows/pr-delivery-gate.yml');
  if (
    workflow.path !== M4_DELIVERY_WORKFLOW ||
    workflow.state !== 'active' ||
    !Number.isSafeInteger(workflow.id)
  ) {
    throw new Error('delivery workflow identity is unavailable');
  }
  const run = api(`actions/runs/${runId}`);
  if (run.id !== runId || !Number.isSafeInteger(run.run_attempt) || run.run_attempt < 1) {
    throw new Error('delivery run or attempt is invalid');
  }
  const jobs = pages(
    `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
    'jobs'
  );
  const receipt = requireDeliverySnapshot(check, workflow.id, run, jobs, tuple);
  const newest = selectDeliveryCheck(pages(route, 'check_runs'), tuple.headSha);
  const current = api(`actions/runs/${runId}`);
  if (
    newest.check.id !== check.id ||
    newest.runId !== runId ||
    current.run_attempt !== receipt.attempt
  ) {
    throw new Error('delivery run or attempt changed during verification');
  }
  return receipt;
}

function verify(root, expected) {
  assertEligible(root, expected);
  const tuple = currentMerge(root, expected);
  const unitFiles = changedUnitFiles(root, tuple);
  const workflow = api('actions/workflows/ci.yml');
  if (
    workflow.path !== M4_HOSTED_WORKFLOW ||
    workflow.state !== 'active' ||
    !Number.isSafeInteger(workflow.id)
  ) {
    throw new Error('CI workflow identity is unavailable');
  }
  const selectedRun = () =>
    selectRun(
      pages(
        `actions/workflows/${workflow.id}/runs?event=pull_request&head_sha=${tuple.headSha}&per_page=100`,
        'workflow_runs'
      ),
      workflow.id,
      tuple
    );
  const run = selectedRun();
  const jobs = pages(
    `actions/runs/${run.id}/attempts/${run.run_attempt}/jobs?per_page=100`,
    'jobs'
  );
  const receipts = Object.keys(M4_HOSTED_STEPS).map(job => {
    const { jobId, steps } = selectJobSteps(job, jobs, run);
    requireCheckRun(api(`check-runs/${jobId}`), run, job, jobId);
    return { job, jobId, steps };
  });
  const unitFileReceipts = verifiedUnitFiles(root, unitFiles, jobs, receipts);
  const latest = selectedRun();
  if (latest.id !== run.id || latest.run_attempt !== run.run_attempt)
    throw new Error('CI run or attempt changed');
  const delivery = verifiedDelivery(tuple);
  if (currentMerge(root, expected).mergeSha !== tuple.mergeSha)
    throw new Error('tested merge changed');
  return {
    ...tuple,
    runId: run.id,
    attempt: run.run_attempt,
    receipts,
    unitFiles: unitFileReceipts,
    delivery,
    verifiedAt: new Date().toISOString(),
  };
}

try {
  const [root, pr, headSha, baseSha, treeSha, ...extra] = process.argv.slice(2);
  if (!root || !/^[1-9]\d*$/u.test(pr) || extra.length) {
    throw new Error('usage: m4-hosted-merge-check.mjs REPO PR HEAD BASE TREE');
  }
  console.log(JSON.stringify(verify(root, { pr: Number(pr), headSha, baseSha, treeSha })));
} catch (error) {
  const message =
    error.status === undefined && error.code === undefined
      ? error.message
      : 'provider or Git evidence is unavailable';
  console.error(`Full M4 verification required: ${message}`);
  process.exitCode = 1;
}
