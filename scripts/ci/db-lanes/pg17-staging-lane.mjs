import yaml from 'js-yaml';
import { provenWorkflowStep } from './workflow-selectors.mjs';

const proofWorkflow = '.github/workflows/ci-pg17-staging.yml';
const proofRunner = 'scripts/ci/staging-pg17-proof.sh';
const proofStep = 'Prove staging fresh release on disposable PG17.12';
const eventGuard =
  "github.event_name == 'pull_request' || (github.event_name == 'schedule' && github.ref == 'refs/heads/main')";
const proofInputs = [
  'packages/database/**',
  '.github/actions/setup/**',
  proofWorkflow,
  '.github/workflows/staging-db-reset.yml',
  'scripts/ci/staging-pg17-proof.*',
  'scripts/ci/staging-db-reset*',
  'scripts/ci/db-lanes/**',
  'scripts/ci/setup-private-node-cache.mjs',
  '.nvmrc',
  '.npmrc',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.json',
];
const testPaths = [
  'test/pg17/staging-fresh-release.test.ts',
  'test/pg17/staging-reset-transaction.test.ts',
];
const expectedInvocation = [
  'pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap',
  ...testPaths,
  '| tee "$tap" || test_result=$?',
].join(' ');

function proofEvents(on) {
  const { pull_request: pr, schedule } = on ?? {};
  return (
    Object.keys(on ?? {}).length === 2 &&
    Array.isArray(pr?.branches) &&
    pr.branches.join() === 'main' &&
    pr.types === undefined &&
    pr['paths-ignore'] === undefined &&
    Array.isArray(pr.paths) &&
    pr.paths.every(path => typeof path === 'string' && !path.startsWith('!')) &&
    proofInputs.every(path => pr.paths.includes(path)) &&
    Array.isArray(schedule) &&
    schedule.length === 1 &&
    schedule[0]?.cron === '17 3 * * *'
  );
}

function optionalFile(read, file) {
  try {
    return read(file);
  } catch (error) {
    if (error.code === 'ENOENT') return '';
    throw error;
  }
}

export function pg17StagingLane(read) {
  const workflowSource = optionalFile(read, proofWorkflow);
  const workflow = yaml.load(workflowSource) ?? {};
  const job = workflow.jobs?.qualify;
  const checkout = job?.steps?.[0];
  const step = provenWorkflowStep(workflow, 'qualify', proofStep, eventGuard);
  if (
    !proofEvents(workflow.on) ||
    Object.keys(workflow.permissions ?? {}).join() !== 'contents' ||
    workflow.permissions.contents !== 'read' ||
    /\$\{\{[^}\n]*\bsecrets\s*[.[]/u.test(workflowSource) ||
    job?.['runs-on'] !== 'ubuntu-24.04' ||
    job.environment !== undefined ||
    job.permissions !== undefined ||
    job.env?.DATABASE_URL !== '' ||
    job.env?.REQUIRE_STAGING_PG17_FRESH_RELEASE !== '1' ||
    !/^actions\/checkout@[a-f\d]{40}$/u.test(checkout?.uses) ||
    checkout.with?.['persist-credentials'] !== false ||
    checkout.with.ref !== undefined ||
    checkout.if !== undefined ||
    checkout['continue-on-error'] ||
    step?.run !== `bash ${proofRunner}`
  ) {
    return [];
  }
  const source = optionalFile(read, proofRunner);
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
      name: 'conditional/pg17-staging-fresh',
      files: testPaths.map(file => `packages/database/${file}`),
    },
  ];
}
