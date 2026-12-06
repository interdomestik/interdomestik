export const M4_HOSTED_REPOSITORY = 'interdomestik/interdomestik';
export const M4_HOSTED_WORKFLOW = '.github/workflows/ci.yml';
export const M4_DELIVERY_WORKFLOW = '.github/workflows/pr-delivery-gate.yml';
export const M4_HOSTED_ACTIONS_APP_ID = 15368;
export const M4_HOSTED_STEPS = Object.freeze({
  'e2e-gate': ['RLS Integration Test'],
  static: ['Static Checks'],
  unit: ['Release Gate Unit Tests', 'Coverage Gate'],
});

const SHA = /^[a-f0-9]{40}$/u;

function requireProof(condition, reason) {
  if (!condition) throw new Error(reason);
}

function exactlyOne(values, predicate, reason) {
  const matches = values.filter(predicate);
  requireProof(matches.length === 1, reason);
  return matches[0];
}

function succeeded(value) {
  return value?.status === 'completed' && value.conclusion === 'success';
}

export function needsFullForPaths(paths) {
  return paths.some(file => {
    const name = file.split('/').at(-1);
    return (
      !name ||
      /^(?:\.github|scripts|tools)\//u.test(file) ||
      /^packages\/[^/]+\/test\//u.test(file) ||
      /(?:config|runner)/iu.test(name) ||
      /(?:^|[.-])(?:fixture|test-support|test-helpers?)[.-]/iu.test(name) ||
      /^(?:package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.npmrc|\.nvmrc|Dockerfile)(?:$|[._-])/iu.test(
        name
      ) ||
      /^(?:\.env|\.prettier|\.eslintrc|\.gitmodules)|(?:playwright|vitest)\./iu.test(name) ||
      /(?:^|\/)(?:test|__tests__|e2e)\/[^/]*(?:setup|bootstrap|global-teardown)[^/]*$/iu.test(file)
    );
  });
}

export function assertCurrentMerge(pull, merge, head, expected) {
  const { pr, headSha, baseSha, mergeSha, treeSha } = expected;
  requireProof(
    Number.isSafeInteger(pr) &&
      pr > 0 &&
      [headSha, baseSha, mergeSha, treeSha].every(sha => SHA.test(sha)),
    'invalid expected PR tuple'
  );
  requireProof(
    pull.number === pr &&
      pull.state === 'open' &&
      pull.draft === false &&
      pull.base?.ref === 'main' &&
      pull.base?.sha === baseSha &&
      pull.base?.repo?.full_name === M4_HOSTED_REPOSITORY &&
      pull.head?.repo?.full_name === M4_HOSTED_REPOSITORY &&
      pull.head?.sha === headSha &&
      typeof pull.head?.ref === 'string' &&
      !/^(?:train-validation|merge-train)\//u.test(pull.head.ref) &&
      pull.merge_commit_sha === mergeSha,
    'PR, head, base or tested merge changed'
  );
  requireProof(
    head.sha === headSha &&
      head.tree?.sha === treeSha &&
      merge.sha === mergeSha &&
      merge.tree?.sha === treeSha &&
      JSON.stringify(merge.parents?.map(parent => parent.sha)) ===
        JSON.stringify([baseSha, headSha]),
    'tested merge parents or tree do not match M4'
  );
}

export function selectRun(runs, workflowId, expected) {
  const candidates = runs.filter(
    run => run.event === 'pull_request' && run.head_sha === expected.headSha
  );
  const newest = Math.max(...candidates.map(run => run.id));
  const run = exactlyOne(
    candidates,
    candidate => candidate.id === newest,
    'no unique latest CI run for exact head'
  );
  requireProof(
    Number.isSafeInteger(run.id) &&
      run.id > 0 &&
      Number.isSafeInteger(run.check_suite_id) &&
      run.workflow_id === workflowId &&
      run.path === M4_HOSTED_WORKFLOW &&
      run.repository?.full_name === M4_HOSTED_REPOSITORY &&
      run.head_repository?.full_name === M4_HOSTED_REPOSITORY &&
      succeeded(run) &&
      Number.isSafeInteger(run.run_attempt) &&
      run.run_attempt >= 1 &&
      Array.isArray(run.pull_requests) &&
      run.pull_requests.length === 1,
    'wrong CI workflow, repository, attempt or associated PR'
  );
  const [pull] = run.pull_requests;
  requireProof(
    pull.number === expected.pr &&
      pull.base?.ref === 'main' &&
      pull.base?.sha === expected.baseSha &&
      pull.head?.sha === expected.headSha,
    'CI run does not prove the frozen PR head and base'
  );
  return run;
}

export function selectJobSteps(jobName, jobs, run) {
  const job = exactlyOne(
    jobs,
    value => value.name === jobName,
    `${jobName}: missing or ambiguous job`
  );
  requireProof(
    succeeded(job) &&
      job.run_id === run.id &&
      job.run_attempt === run.run_attempt &&
      job.head_sha === run.head_sha &&
      Number.isSafeInteger(job.id) &&
      Array.isArray(job.steps),
    `${jobName}: expected job did not run successfully in this attempt`
  );
  const steps = M4_HOSTED_STEPS[jobName].map(name => {
    const step = exactlyOne(
      job.steps,
      value => value.name === name,
      `${jobName}: missing or ambiguous ${name}`
    );
    requireProof(
      succeeded(step) && Number.isSafeInteger(step.number),
      `${jobName}: ${name} did not run successfully`
    );
    return { name, number: step.number };
  });
  return { jobId: job.id, steps };
}

export function requireCheckRun(check, run, jobName, jobId) {
  requireProof(
    check.id === jobId &&
      check.app?.id === M4_HOSTED_ACTIONS_APP_ID &&
      check.check_suite?.id === run.check_suite_id &&
      check.head_sha === run.head_sha &&
      check.name === jobName &&
      check.details_url ===
        `https://github.com/${M4_HOSTED_REPOSITORY}/actions/runs/${run.id}/job/${jobId}` &&
      succeeded(check),
    `${jobName}: not its exact successful GitHub Actions check run`
  );
}

export function selectDeliveryCheck(checks, headSha) {
  const check = exactlyOne(
    checks,
    value => value.name === 'delivery-gate',
    'delivery-gate unavailable for exact head'
  );
  requireProof(
    check.head_sha === headSha && check.app?.id === M4_HOSTED_ACTIONS_APP_ID && succeeded(check),
    'delivery-gate did not pass on the exact head'
  );
  const url =
    /^https:\/\/github\.com\/interdomestik\/interdomestik\/actions\/runs\/([1-9][0-9]*)\/job\/([1-9][0-9]*)$/u.exec(
      check.details_url
    );
  requireProof(url && Number(url[2]) === check.id, 'delivery-gate provider link is not exact');
  return { check, runId: Number(url[1]) };
}

export function requireDeliverySnapshot(check, workflowId, run, jobs, tuple) {
  requireProof(
    run.path === M4_DELIVERY_WORKFLOW &&
      run.workflow_id === workflowId &&
      run.event === 'pull_request' &&
      run.head_sha === tuple.headSha &&
      run.repository?.full_name === M4_HOSTED_REPOSITORY &&
      run.head_repository?.full_name === M4_HOSTED_REPOSITORY &&
      succeeded(run) &&
      Number.isSafeInteger(run.run_attempt) &&
      run.run_attempt >= 1,
    'wrong delivery workflow, repository or run'
  );
  const job = exactlyOne(
    jobs,
    value => value.name === 'delivery-gate',
    'missing or ambiguous delivery job'
  );
  requireProof(
    job.id === check.id &&
      job.run_id === run.id &&
      job.run_attempt === run.run_attempt &&
      job.head_sha === tuple.headSha &&
      succeeded(job) &&
      Array.isArray(job.steps),
    'delivery job does not bind the expected attempt'
  );
  requireCheckRun(check, run, job.name, job.id);
  const step = exactlyOne(
    job.steps,
    value => value.name.startsWith('feedback-snapshot:v1:'),
    'missing or ambiguous delivery snapshot step'
  );
  const prefix = `feedback-snapshot:v1:${tuple.pr}:${tuple.baseSha}:${tuple.headSha}:${tuple.mergeSha}:`;
  requireProof(
    succeeded(step) &&
      step.name.startsWith(prefix) &&
      /^[a-f0-9]{64}$/u.test(step.name.slice(prefix.length)),
    'delivery snapshot does not prove the exact PR, base, head and tested merge'
  );
  return { runId: run.id, attempt: run.run_attempt, jobId: job.id, step: step.number };
}
