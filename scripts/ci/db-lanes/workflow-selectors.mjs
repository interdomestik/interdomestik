import { isDeepStrictEqual } from 'node:util';

function unconditional(condition) {
  return (
    condition === undefined ||
    condition === true ||
    (typeof condition === 'string' &&
      condition.replace(/^\$\{\{(.*)\}\}$/u, '$1').trim() === 'true')
  );
}

function jobRuns(jobs, name, expectedCondition, ancestors = new Set()) {
  if (!Object.hasOwn(jobs, name) || ancestors.has(name)) return false;
  const job = jobs[name];
  if (
    !job ||
    !(expectedCondition === undefined ? unconditional(job.if) : job.if === expectedCondition) ||
    job.strategy !== undefined ||
    !Array.isArray(job.steps) ||
    !job.steps.length
  )
    return false;
  const prerequisites = typeof job.needs === 'string' ? [job.needs] : job.needs;
  if (prerequisites === undefined) return true;
  const path = new Set([...ancestors, name]);
  return (
    Array.isArray(prerequisites) &&
    prerequisites.every(
      needed => typeof needed === 'string' && jobRuns(jobs, needed, undefined, path)
    )
  );
}

export function provenWorkflowStep(workflow, jobName, stepName, jobCondition) {
  const { jobs } = workflow;
  if (!jobs || workflow.defaults !== undefined || !jobRuns(jobs, jobName, jobCondition))
    return undefined;
  const job = jobs[jobName];
  if (job.defaults !== undefined || job['continue-on-error']) return undefined;
  const step = mandatoryStep(job.steps, step => step.name === stepName);
  return step?.shell === undefined ? step : undefined;
}

function mandatoryStep(steps, match) {
  if (!Array.isArray(steps)) return undefined;
  const matches = steps.filter(step => step && match(step));
  if (matches.length !== 1) return undefined;
  const [step] = matches;
  if (
    !unconditional(step.if) ||
    step['continue-on-error'] ||
    step['working-directory'] !== undefined
  )
    return undefined;
  return step;
}

const hostedRunner = 'node scripts/ci/hosted-audit-contracts.mjs';
const admission =
  "${{ github.event_name != 'pull_request' || github.event.pull_request.draft == false || needs.validation-surface.outputs.run_broad == 'true' }}";
const checkout =
  "${{ github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && github.head_ref == 'codex/ida-t115-od17-performance-proof' && github.event.pull_request.head.sha || github.sha }}";
const eventInputs = {
  EVENT_NAME: '${{ github.event_name }}',
  BASE_SHA: '${{ github.event.pull_request.base.sha }}',
  HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
  PR_DRAFT: '${{ github.event.pull_request.draft }}',
};

function checkoutAt(job, ref) {
  const step = mandatoryStep(job?.steps, candidate =>
    candidate.uses?.startsWith('actions/checkout@')
  );
  return step === job?.steps?.[0] && step?.with?.ref === ref && step.with.path === undefined;
}

// The required verdict's shell block is compared as text.
const verifyMatrix = `if [[ "$AUDIT_CONTRACTS_ENABLED" == 'true' && "$AUDIT_MATRIX_RESULT" == 'success' ]]; then
  for attempt in 1 2 3; do
    if pages=$(gh api --paginate --slurp "/repos/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID/jobs?filter=all&per_page=100"); then
      if printf '%s' "$pages" | ${hostedRunner} verify; then
        exit 0
      else
        verify_status=$?
      fi
      if [[ "$verify_status" != '75' ]]; then
        exit "$verify_status"
      fi
    fi
    if [[ "$attempt" == '3' ]]; then
      echo "::error::Could not obtain valid hosted audit job pages from GitHub. Rerun the audit job."
      exit 1
    fi
    sleep "$attempt"
  done
else
  ${hostedRunner} verify
fi`;

// Match the current required audit wiring. An unfamiliar shape leaves contracts in the fallback.
export function requiredAuditMatrix(ci, reusable, verdict) {
  const pr = ci?.on?.pull_request;
  const jobs = ci?.jobs ?? {};
  const caller = jobs['audit-contracts'];
  const audit = jobs.audit;
  const planner = reusable?.jobs?.['audit-contract-plan'];
  const matrix = reusable?.jobs?.['audit-contracts'];
  const planStep = mandatoryStep(planner?.steps, step => step.id === 'plan');
  const shardStep = mandatoryStep(matrix?.steps, step => step.name === 'Run audit contract shard');
  const verdictStep = mandatoryStep(
    audit?.steps,
    step => step.uses === './.github/actions/ci-audit-verdict'
  );
  const verify = mandatoryStep(
    verdict?.runs?.steps,
    step => step.name === 'Verify audit contract matrix'
  );
  const everyEventInput = env =>
    Object.entries(eventInputs).every(([key, value]) => env?.[key] === value);
  return (
    ci?.defaults === undefined &&
    reusable?.defaults === undefined &&
    isDeepStrictEqual(pr?.branches, ['**']) &&
    Object.keys(pr).every(key => key === 'branches' || key === 'types') &&
    Array.isArray(pr.types) &&
    ['opened', 'synchronize', 'reopened', 'ready_for_review'].every(event =>
      pr.types.includes(event)
    ) &&
    jobRuns(jobs, 'validation-surface') &&
    [caller, audit, planner, matrix].every(
      job => job && !job['continue-on-error'] && job.defaults === undefined
    ) &&
    unconditional(caller.if) &&
    caller.strategy === undefined &&
    isDeepStrictEqual(caller.needs, ['validation-surface']) &&
    caller.uses === './.github/workflows/ci-audit-contracts.yml' &&
    caller.with?.enabled === admission &&
    caller.with?.['checkout-sha'] === checkout &&
    reusable?.on?.workflow_call?.inputs?.enabled?.type === 'boolean' &&
    reusable.on.workflow_call.outputs?.digest?.value ===
      '${{ jobs.audit-contract-plan.outputs.digest }}' &&
    everyEventInput(reusable.env) &&
    reusable.env.AUDIT_CHECKOUT_SHA === '${{ inputs.checkout-sha }}' &&
    reusable.env.AUDIT_CONTRACTS_ENABLED === '${{ inputs.enabled }}' &&
    unconditional(planner.if) &&
    planner.strategy === undefined &&
    planner.needs === undefined &&
    planner.env === undefined &&
    planner.outputs?.matrix === '${{ steps.plan.outputs.matrix }}' &&
    planner.outputs?.digest === '${{ steps.plan.outputs.digest }}' &&
    checkoutAt(planner, '${{ env.AUDIT_CHECKOUT_SHA }}') &&
    planStep?.run === `${hostedRunner} plan >> "$GITHUB_OUTPUT"` &&
    planStep.env === undefined &&
    planStep.shell === undefined &&
    isDeepStrictEqual(matrix.needs, ['audit-contract-plan']) &&
    matrix.if === 'inputs.enabled' &&
    isDeepStrictEqual(matrix.strategy, {
      'fail-fast': false,
      matrix: { shard: '${{ fromJSON(needs.audit-contract-plan.outputs.matrix) }}' },
    }) &&
    isDeepStrictEqual(matrix.env, {
      AUDIT_PLAN_DIGEST: '${{ needs.audit-contract-plan.outputs.digest }}',
      AUDIT_SHARD: '${{ matrix.shard }}',
    }) &&
    checkoutAt(matrix, '${{ env.AUDIT_CHECKOUT_SHA }}') &&
    shardStep?.run === `${hostedRunner} shard` &&
    shardStep.env === undefined &&
    shardStep.shell === undefined &&
    (audit.name === undefined || audit.name === 'audit') &&
    audit.if === 'always()' &&
    audit.strategy === undefined &&
    isDeepStrictEqual(audit.needs, ['validation-surface', 'audit-contracts']) &&
    checkoutAt(audit, checkout) &&
    !!verdictStep &&
    everyEventInput(audit.env) &&
    audit.env.AUDIT_CHECKOUT_SHA === checkout &&
    audit.env.AUDIT_CONTRACTS_ENABLED === admission &&
    audit.env.AUDIT_PLAN_DIGEST === '${{ needs.audit-contracts.outputs.digest }}' &&
    audit.env.AUDIT_MATRIX_RESULT === '${{ needs.audit-contracts.result }}' &&
    audit.env.AUDIT_VALIDATION_RESULT === '${{ needs.validation-surface.result }}' &&
    verdict.runs?.using === 'composite' &&
    verify?.shell === 'bash' &&
    isDeepStrictEqual(verify.env, { GH_TOKEN: '${{ github.token }}' }) &&
    verify.run?.trimEnd() === verifyMatrix
  );
}
