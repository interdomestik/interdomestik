import { provenWorkflowStep } from './workflow-selectors.mjs';

const jobName = 'pg17-staging-fresh';
const proofRunner = 'scripts/ci/staging-pg17-proof.sh';
const proofStep = 'Prove staging fresh release on disposable PG17.12';
const requirement = 'Require PostgreSQL 17.12 qualification';
const testPaths = [
  'test/pg17/staging-fresh-release.test.ts',
  'test/pg17/staging-reset-transaction.test.ts',
];
const expectedInvocation = [
  'pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap',
  ...testPaths,
  '| tee "$tap" || test_result=$?',
].join(' ');

function auditRequiresLane(workflow) {
  const audit = workflow.jobs?.audit;
  const guards = audit?.steps?.filter(step => step.name === requirement);
  const guard = guards?.[0];
  const verdict = audit?.steps?.find(step => step.uses === './.github/actions/ci-audit-verdict');
  return (
    guards?.length === 1 &&
    audit.if === 'always()' &&
    !audit['continue-on-error'] &&
    Array.isArray(audit.needs) &&
    audit.needs.includes(jobName) &&
    guard.if === "always() && needs.pg17-staging-fresh.result != 'success'" &&
    guard.run === 'exit 1' &&
    !guard['continue-on-error'] &&
    verdict !== undefined &&
    audit.steps.indexOf(guard) < audit.steps.indexOf(verdict)
  );
}

export function pg17StagingLane(workflow, read) {
  const job = workflow.jobs?.[jobName];
  if (!job) return [];
  const step = provenWorkflowStep(workflow, jobName, proofStep);
  if (
    !auditRequiresLane(workflow) ||
    job['runs-on'] !== 'ubuntu-24.04' ||
    job.environment !== undefined ||
    job.env?.DATABASE_URL !== '' ||
    job.env?.REQUIRE_STAGING_PG17_FRESH_RELEASE !== '1' ||
    step?.run !== `bash ${proofRunner}`
  ) {
    return [];
  }
  const source = read(proofRunner);
  const commands = source.replace(/[ \t]+\\\r?\n[ \t]*/gu, ' ').split('\n');
  if (
    !/^image='docker\.io\/library\/postgres:17\.12@sha256:[a-f\d]{64}'$/mu.test(source) ||
    !source.includes('--platform linux/amd64') ||
    !commands.includes(expectedInvocation)
  ) {
    return [];
  }
  return [
    {
      name: 'audit/pg17-staging-fresh',
      files: testPaths.map(file => `packages/database/${file}`),
    },
  ];
}
