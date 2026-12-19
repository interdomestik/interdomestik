import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { contractSuitePlan } from './contract-suite-run.mjs';
import { runParallel } from './contract-test-shards.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SHA = /^[a-f0-9]{40}$/u;
const JOB_PREFIX = 'Audit contract lanes / audit-contracts (';
// The hosted audit action retries only this verifier failure.
const INVALID_JOB_PAGES_EXIT = 75;
class InvalidAuditJobPagesError extends Error {
  constructor() {
    super('GitHub returned incomplete or invalid audit job pages. Rerun the audit job.');
  }
}
const weights = JSON.parse(
  readFileSync(new URL('hosted-audit-weights.json', import.meta.url), 'utf8')
).seconds;

function balance(files, count, fallbackSeconds) {
  const weight = file => weights[file] ?? fallbackSeconds;
  const bins = Array.from({ length: Math.min(count, files.length) }, () => ({
    seconds: 0,
    files: [],
  }));
  // Assign the longest estimated file to the lightest bucket, with stable ties.
  const ordered = [...files].sort((a, b) => weight(b) - weight(a) || (a < b ? -1 : 1));
  for (const file of ordered) {
    const bin = bins.reduce((best, next) => (next.seconds < best.seconds ? next : best), bins[0]);
    bin.files.push(file);
    bin.seconds += weight(file);
  }
  return bins;
}

export function planHostedAudit({ root = ROOT, selectLane } = {}) {
  // The hosted matrix already balances the original core across five jobs.
  const { lane, reason, shards } = contractSuitePlan({ root, selectLane, splitCore: false });
  const jobs = [];
  for (const [name, files] of Object.entries(shards)) {
    if (name === 'core' || name === 'core-checks') {
      const bins = name === 'core' ? balance(files, 5, 10) : balance(files, 3, 17);
      bins.forEach(({ files: selected }, index) =>
        jobs.push({ id: `${name}-${index + 1}`, files: selected })
      );
    } else if (files.length) {
      jobs.push({ id: name, files });
    }
  }
  if (!jobs.length) throw new Error('Hosted audit has no selected contracts.');
  return { lane, reason, jobs };
}

function readAuditJobPages(input) {
  let pages;
  try {
    pages = JSON.parse(input);
  } catch {
    throw new InvalidAuditJobPagesError();
  }
  if (!Array.isArray(pages) || !pages.length || pages.some(page => !Array.isArray(page?.jobs))) {
    throw new InvalidAuditJobPagesError();
  }

  const jobs = pages.flatMap(page => page.jobs);
  if (
    pages.some(page => page.total_count !== jobs.length) ||
    jobs.some(
      job => !Number.isSafeInteger(job?.id) || job.id < 1 || typeof job.name !== 'string'
    ) ||
    new Set(jobs.map(job => job.id)).size !== jobs.length
  ) {
    throw new InvalidAuditJobPagesError();
  }
  return jobs;
}

function auditShardStepState(steps) {
  if (steps === undefined) return 'failure';
  if (!Array.isArray(steps)) return 'invalid';

  const runs = steps.filter(step => step?.name === 'Run audit contract shard');
  if (
    runs.length > 1 ||
    runs.some(run => run.status !== 'completed' || run.conclusion !== 'success')
  ) {
    return 'failure';
  }
  if (steps.some(step => typeof step?.name !== 'string')) return 'invalid';
  return runs.length === 1 ? 'success' : 'failure';
}

export function verifyHostedAuditJobs({ ids, jobs, runId, attempt }) {
  if (!Number.isSafeInteger(runId) || !Number.isSafeInteger(attempt) || runId < 1 || attempt < 1) {
    throw new Error('Invalid hosted audit workflow identity.');
  }
  const expected = new Map(ids.map(id => [`${JOB_PREFIX}${id})`, new Map()]));
  for (const job of jobs) {
    if (typeof job.name !== 'string' || !job.name.startsWith(JOB_PREFIX)) continue;
    const attempts = expected.get(job.name);
    if (
      !attempts ||
      job.run_id !== runId ||
      !Number.isSafeInteger(job.run_attempt) ||
      job.run_attempt < 1 ||
      job.run_attempt > attempt ||
      attempts.has(job.run_attempt)
    ) {
      throw new Error(`Unexpected or ambiguous contract job: ${job.name}`);
    }
    attempts.set(job.run_attempt, job);
  }
  let invalidSteps = false;
  for (const [name, attempts] of expected) {
    const latest = attempts.get(Math.max(...attempts.keys()));
    const stepState = auditShardStepState(latest?.steps);
    if (
      latest?.status !== 'completed' ||
      latest?.conclusion !== 'success' ||
      stepState === 'failure'
    ) {
      throw new Error(`Contract job has no successful latest result: ${name}`);
    }
    invalidSteps ||= stepState === 'invalid';
  }
  if (invalidSteps) throw new InvalidAuditJobPagesError();
}

function requirePlan(env) {
  const revision = execFileSync('/usr/bin/git', ['rev-parse', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  }).trim();
  if (!SHA.test(env.AUDIT_CHECKOUT_SHA ?? '') || revision !== env.AUDIT_CHECKOUT_SHA) {
    throw new Error('Audit checkout does not match the requested revision.');
  }
  const plan = planHostedAudit();
  const digest = createHash('sha256').update(JSON.stringify({ revision, plan })).digest('hex');
  return { plan, digest };
}

function inspectAuditPrerequisites(env, enabled) {
  if (env.AUDIT_VALIDATION_RESULT !== 'success') {
    throw new Error('Audit preflight was unsuccessful.');
  }
  if (enabled === 'false' && env.AUDIT_MATRIX_RESULT === 'success' && !env.AUDIT_PLAN_DIGEST) {
    return false;
  }
  if (enabled !== 'true' || env.AUDIT_MATRIX_RESULT !== 'success') {
    throw new Error('The planned audit contract matrix did not succeed.');
  }
  return true;
}

async function main(mode, env) {
  const enabled = env.AUDIT_CONTRACTS_ENABLED;
  if (enabled !== 'true' && enabled !== 'false') throw new Error('Audit admission is missing.');
  if (mode === 'plan') {
    if (enabled === 'false') return 0;
    const { plan, digest } = requirePlan(env);
    const matrix = JSON.stringify(plan.jobs.map(job => job.id));
    process.stdout.write(`matrix=${matrix}\ndigest=${digest}\n`);
    return 0;
  }
  if (mode === 'verify' && !inspectAuditPrerequisites(env, enabled)) return 0;
  if (enabled !== 'true') throw new Error('Contract shard execution was not planned.');
  const { plan, digest } = requirePlan(env);
  if (digest !== env.AUDIT_PLAN_DIGEST) throw new Error('Audit plan or checkout changed.');
  if (mode === 'shard') {
    const selected = plan.jobs.find(job => job.id === env.AUDIT_SHARD);
    if (!selected) throw new Error('Unknown or empty audit contract shard.');
    const files = new Set(selected.files);
    return runParallel({
      root: ROOT,
      select: candidates => candidates.filter(file => files.has(file)),
      splitCore: false,
    });
  }
  if (mode === 'verify') {
    const jobs = readAuditJobPages(readFileSync(0, 'utf8'));
    verifyHostedAuditJobs({
      ids: plan.jobs.map(job => job.id),
      jobs,
      runId: Number(env.GITHUB_RUN_ID),
      attempt: Number(env.GITHUB_RUN_ATTEMPT),
    });
    return 0;
  }
  throw new Error('Expected hosted audit plan, shard, or verify.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = await main(process.argv[2], process.env);
  } catch (error) {
    console.error(`Hosted audit failed: ${error.message}`);
    process.exitCode = error instanceof InvalidAuditJobPagesError ? INVALID_JOB_PAGES_EXIT : 1;
  }
}
