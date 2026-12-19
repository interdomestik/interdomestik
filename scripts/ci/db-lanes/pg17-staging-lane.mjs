import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { A1_RESET_ADMISSION } from '../tenant-guard/a1-reset-admission.mjs';
import { sha256 } from '../tenant-guard/rules-digest.mjs';
import { provenWorkflowStep } from './workflow-selectors.mjs';

const proofWorkflow = '.github/workflows/ci-pg17-staging.yml';
const proofRunner = 'scripts/ci/staging-pg17-proof.sh';
const proofStep = 'Prove staging fresh release on disposable PG17.12';
const a1WorkflowRunner = 'scripts/ci/staging-pg17-a1.sh';
const proofRun = `bash ${proofRunner}`;
const proofRunWithA1 = `${proofRun} && bash ${a1WorkflowRunner}`;
const recoveryRunner = 'scripts/ci/staging-pg17-runtime-recovery.sh';
const proofRunWithRecovery = `${proofRunWithA1} && bash ${recoveryRunner}`;
const protectedRunner = 'scripts/ci/staging-db-reset-pg17.sh';
const protectedRun = `${proofRunWithRecovery} && bash ${protectedRunner}`;
const protectedRunnerSha256 = '5e28b058683f8acb233dae5ee154d5f15e07c46bdfba87d431670b7f766c09c2';
const protectedTest = 'test/pg17/a1-reset-protected.test.ts';
const protectedFixture = 'test/pg17/a1-reset-protected.fixture.ts';
const readbackWorkflow = '.github/workflows/staging-db-reset-readback.yml';
const recoveryTest = 'test/pg17/staging-runtime-recovery.test.ts';
const recoveryInputs = [recoveryRunner, 'scripts/ci/runtime-attestation/**'];
const recoveryRunnerSha256 = '2801cfe97403ffbe71bc5b349f2d9c831d6dadaf5e270964d55b279ba9553284';
const a1Script = 'test:a1-reset:pg17';
const a1Inputs = [
  a1WorkflowRunner,
  'scripts/ci/tenant-guard/a1-reset-admission.mjs',
  'scripts/ci/tenant-guard/rules-digest.mjs',
];
const database = 'packages/database';
const a1Runner = 'test/pg17/a1-reset-disposable.sh';
const a1Tests = ['test/pg17/a1-reset-disposable.test.ts', 'test/pg17/a1-reset-receipt.test.ts'];
const a1Files = [
  ...A1_RESET_ADMISSION.files.map(({ file }) => file),
  ...[
    a1Runner,
    ...a1Tests,
    'test/pg17/a1-reset-disposable.fixture.ts',
    'test/a1-reset-dependencies.test.ts',
    'test/a1-reset-provenance.test.ts',
  ].map(file => `${database}/${file}`),
];
// Prove the workflow dispatcher's readiness check, package script and error handling.
const a1WorkflowRunnerSha256 = '0649018777451d7632da47a906a1f3550c6d56b32bca6986e3fdfdea30998c35';
// Prove the frozen runner, including its independent container setup, failure handling and cleanup.
const a1RunnerSha256 = '7249cdbbc5e2efb8e38133a73c1c00469ada3917c2359a0ffeb6c709e1dca179';
const pinnedImage = /^image='docker\.io\/library\/postgres:17\.12@sha256:[a-f\d]{64}'$/mu;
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
const recoveryInvocation = expectedInvocation.replace(testPaths.join(' '), recoveryTest);

function normalizedCommands(source) {
  return source
    .split(/\r?\n/u)
    .map(line => line.trim())
    .join('\n')
    .replaceAll('\\\n', '')
    .split('\n');
}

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
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function a1ResetReady(read, proofSource) {
  const manifest = optionalFile(read, `${database}/package.json`);
  const pkg = manifest === undefined ? {} : JSON.parse(manifest);
  const scripts = pkg.scripts ?? {};
  const files = new Map(a1Files.map(file => [file, optionalFile(read, file)]));
  if (!Object.hasOwn(scripts, a1Script) && [...files.values()].every(text => text === undefined))
    return false;

  for (const [file, text] of files)
    if (!text?.trim()) throw new Error(`Incomplete A1 PG17 delivery: missing or empty ${file}`);
  if (pkg.name !== '@interdomestik/database' || scripts[a1Script] !== `bash ${a1Runner}`)
    throw new Error(`Incomplete A1 PG17 delivery: expected package script ${a1Script}`);

  const runner = files.get(`${database}/${a1Runner}`);
  const image = proofSource.match(pinnedImage)?.[0];
  const invocation = `pnpm exec tsx --test --test-concurrency=1 ${a1Tests.join(' ')}`;
  if (
    sha256(runner) !== a1RunnerSha256 ||
    !image ||
    !runner.split(/\r?\n/u).includes(image) ||
    !runner.split(/\r?\n/u).includes(invocation)
  )
    throw new Error('Unproven A1 PG17 runner, image or test selections');
  return true;
}

function recoveryReady(read, paths, proofSource) {
  const runner = optionalFile(read, recoveryRunner) ?? '';
  const image = proofSource.match(pinnedImage)?.[0];
  return (
    recoveryInputs.every(file => paths.includes(file)) &&
    Boolean(optionalFile(read, `${database}/${recoveryTest}`)?.trim()) &&
    sha256(runner) === recoveryRunnerSha256 &&
    Boolean(image) &&
    runner.split(/\r?\n/u).includes(image) &&
    normalizedCommands(runner).includes(recoveryInvocation)
  );
}

function protectedReady(read, paths, proofSource) {
  const source = optionalFile(read, protectedRunner) ?? '';
  const image = proofSource.match(pinnedImage)?.[0];
  const invocation = expectedInvocation.replace(testPaths.join(' '), protectedTest);
  return paths.includes(readbackWorkflow) &&
    Boolean(optionalFile(read, readbackWorkflow)?.trim()) &&
    [protectedTest, protectedFixture].every(file => optionalFile(read, `${database}/${file}`)?.trim()) &&
    sha256(source) === protectedRunnerSha256 &&
    Boolean(image) && source.split(/\r?\n/u).includes(image) &&
    normalizedCommands(source).includes(invocation);
}

export function pg17StagingLane(read) {
  const workflowSource = optionalFile(read, proofWorkflow) ?? '';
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
    ![proofRun, proofRunWithA1, proofRunWithRecovery, protectedRun].includes(step?.run)
  ) {
    return [];
  }
  const source = optionalFile(read, proofRunner) ?? '';
  if (
    !pinnedImage.test(source) ||
    !source.includes('--platform linux/amd64') ||
    !normalizedCommands(source).includes(expectedInvocation)
  ) {
    return [];
  }
  const lanes = [
    {
      name: 'conditional/pg17-staging-fresh',
      files: testPaths.map(file => `packages/database/${file}`),
    },
  ];
  if (!a1ResetReady(read, source)) return lanes;
  if (
    [proofRunWithA1, proofRunWithRecovery, protectedRun].includes(step.run) &&
    step.env === undefined &&
    checkout.with.path === undefined &&
    a1Inputs.every(file => workflow.on.pull_request.paths.includes(file)) &&
    sha256(optionalFile(read, a1WorkflowRunner) ?? '') === a1WorkflowRunnerSha256
  ) {
    lanes.push({
      name: 'conditional/pg17-a1-reset',
      files: a1Tests.map(file => `${database}/${file}`),
    });
    if (
      [proofRunWithRecovery, protectedRun].includes(step.run) &&
      recoveryReady(read, workflow.on.pull_request.paths, source)
    ) {
      lanes.push({
        name: 'conditional/pg17-staging-runtime-recovery',
        files: [`${database}/${recoveryTest}`],
      });
      if (step.run === protectedRun && protectedReady(read, workflow.on.pull_request.paths, source)) {
        lanes.push({ name: 'conditional/pg17-a1-protected', files: [`${database}/${protectedTest}`] });
      }
    }
  }
  return lanes;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = file => readFileSync(file, 'utf8');
  console.log(a1ResetReady(read, read(proofRunner)) ? 'ready' : 'absent');
}
