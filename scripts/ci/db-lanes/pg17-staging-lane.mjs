import yaml from 'js-yaml';
import { provenWorkflowStep } from './workflow-selectors.mjs';

const jobName = 'pg17-staging-fresh';
const proofWorkflow = '.github/workflows/ci-pg17-staging.yml';
const auditAction = '.github/actions/ci-audit-verdict';
const proofRunner = 'scripts/ci/staging-pg17-proof.sh';
const proofStep = 'Prove staging fresh release on disposable PG17.12';
const requiredCheck = [
  'if [[ "${AUDIT_PG17_RESULT:-}" != \'success\' ]]; then',
  '  echo "::error::Disposable PostgreSQL 17.12 qualification must pass."',
  '  exit 1',
  'fi',
].join('\n');
const testPaths = [
  'test/pg17/staging-fresh-release.test.ts',
  'test/pg17/staging-reset-transaction.test.ts',
];
const expectedInvocation = [
  'pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap',
  ...testPaths,
  '| tee "$tap" || test_result=$?',
].join(' ');

function auditRequiresLane(workflow, read) {
  const audit = workflow.jobs?.audit;
  const verdict = audit?.steps?.find(step => step.uses === `./${auditAction}`);
  if (
    audit?.if !== 'always()' ||
    audit['continue-on-error'] ||
    !Array.isArray(audit.needs) ||
    !audit.needs.includes(jobName) ||
    audit.env?.AUDIT_PG17_RESULT !== '${{ needs.pg17-staging-fresh.result }}' ||
    !verdict ||
    verdict.if !== undefined ||
    verdict['continue-on-error']
  ) {
    return false;
  }
  const steps = yaml.load(read(`${auditAction}/action.yml`)).runs?.steps;
  const guard = steps?.find(step => step.name === 'Run lightweight governance audits');
  return (
    guard?.if === undefined &&
    typeof guard?.run === 'string' &&
    guard.run.startsWith(`${requiredCheck}\n`)
  );
}

export function pg17StagingLane(workflow, read) {
  const caller = workflow.jobs?.[jobName];
  if (
    !caller ||
    Object.keys(caller).length !== 1 ||
    caller.uses !== `./${proofWorkflow}` ||
    !auditRequiresLane(workflow, read)
  ) {
    return [];
  }
  const workflowSource = read(proofWorkflow);
  const reusable = yaml.load(workflowSource);
  const job = reusable.jobs?.qualify;
  const step = provenWorkflowStep(reusable, 'qualify', proofStep);
  if (
    Object.keys(reusable.on ?? {}).join() !== 'workflow_call' ||
    reusable.on.workflow_call !== null ||
    Object.keys(reusable.permissions ?? {}).join() !== 'contents' ||
    reusable.permissions.contents !== 'read' ||
    /\$\{\{\s*secrets\./u.test(workflowSource) ||
    job?.['runs-on'] !== 'ubuntu-24.04' ||
    job.environment !== undefined ||
    job.env?.DATABASE_URL !== '' ||
    job.env?.REQUIRE_STAGING_PG17_FRESH_RELEASE !== '1' ||
    step?.run !== `bash ${proofRunner}`
  ) {
    return [];
  }
  const source = read(proofRunner);
  const commands = source
    .split(/\r?\n/u)
    .map(line => line.trim())
    .join('\n')
    .replaceAll('\\\n', '')
    .split('\n');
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
