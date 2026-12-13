import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import yaml from 'js-yaml';
import { selectedAuditContracts } from './audit-selection.mjs';
import { coverageTargets } from './coverage-lane.mjs';
import { provenWorkflowStep } from './workflow-selectors.mjs';

export const isContractTest = file => /^scripts\/ci\/(?!\.)[^/]+\.test\.mjs$/u.test(file);
export const isReleaseGateTest = file => /^scripts\/release-gate\/[\w.-]+\.test\.ts$/u.test(file);

const requiredFlags = new Set([
  'REQUIRE_DOMAIN_EVENT_RELAY_SQL_PROOF=1',
  'REQUIRE_RLS_INTEGRATION=1',
  'MESSAGE_RLS_INTEGRATION=1',
  'BILLING_RLS_INTEGRATION=1',
]);
const goldenPrefix = 'tsx test/pg/seed-golden-suite-runner.ts ';
const goldenFiles = ['baseline', 'admission', 'sessions', 'search-path', 'transactions'].map(
  name => `test/pg/seed-golden-first-build-${name}.test.ts`
);
const runnerPrefixes = [
  goldenPrefix,
  'tsx --test --test-concurrency=1 ',
  'tsx --test ',
  'vitest run --no-file-parallelism ',
  'vitest run ',
];

const packageInvocation = /^pnpm --filter @interdomestik\/([\w-]+) (test:[\w-]+)$/u;
const prepareCommand = [
  'pnpm db:migrate',
  'if [[ "${{ github.event_name }}" != "pull_request" ]]; then',
  '  pnpm seed:e2e',
  '  pnpm seed:assert-e2e',
  'fi',
  'pnpm db:journal:parity',
].join('\n');

class UnprovenSelector extends Error {}

const workflowPath = '.github/workflows/ci.yml';
const auditContractsPath = '.github/workflows/ci-audit-contracts.yml';
const auditWorkflowPaths = [
  workflowPath,
  auditContractsPath,
  '.github/actions/ci-audit-verdict/action.yml',
];

function loadWorkflow(source) {
  const workflow = yaml.load(source.toString('utf8'));
  const jobs = workflow?.jobs;
  if (!jobs || typeof jobs !== 'object' || Array.isArray(jobs) || !Object.keys(jobs).length) {
    throw new UnprovenSelector('Missing workflow jobs');
  }
  if (Object.values(jobs).some(job => !job || typeof job !== 'object' || Array.isArray(job))) {
    throw new UnprovenSelector('Invalid workflow job');
  }
  return workflow;
}

function findUnprovenAuditWorkflow(root, baseSha, workflowSource) {
  return auditWorkflowPaths.find(file => {
    try {
      const source = file === workflowPath ? workflowSource : readFileSync(join(root, file));
      const base = execFileSync('/usr/bin/git', ['show', '--no-textconv', `${baseSha}:${file}`], {
        cwd: root,
        env: {
          PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
          GIT_NO_LAZY_FETCH: '1',
          GIT_NO_REPLACE_OBJECTS: '1',
        },
        maxBuffer: 4 * 1024 * 1024,
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 30_000,
      });
      if (!source.equals(base)) return true;
      if (file === auditContractsPath) loadWorkflow(source);
      return false;
    } catch {
      return true;
    }
  });
}

function testArguments(part, name, script) {
  const args = part.split(' ');
  let runnerIndex = 0;
  while (requiredFlags.has(args[runnerIndex])) runnerIndex += 1;
  const command = args.slice(runnerIndex).join(' ');
  const prefix = runnerPrefixes.find(value => command.startsWith(value));
  if (!prefix) throw new UnprovenSelector(`Unsupported runner in ${name} ${script}`);
  const files = command.slice(prefix.length).split(' ');
  if (
    prefix === goldenPrefix &&
    (name !== 'database' || files.join(' ') !== goldenFiles.join(' '))
  ) {
    throw new UnprovenSelector('Golden wrapper requires its exact five database suites');
  }
  if (
    files.some(file => !/^(?:src|test)\/(?:[\w-][\w.-]*\/)*[\w-][\w.-]*\.test\.tsx?$/u.test(file))
  ) {
    throw new UnprovenSelector(`Unsupported file selector in ${name} ${script}`);
  }
  const messageProof =
    name === 'domain-claims' &&
    files.some(file => /^src\/claims\/message-integration\/.+\.integration\.test\.ts$/u.test(file));
  const billingProof = name === 'domain-membership-billing' && prefix.startsWith('vitest ');
  const flags = args.slice(0, runnerIndex);
  if (messageProof && !flags.includes('MESSAGE_RLS_INTEGRATION=1')) {
    throw new UnprovenSelector(`Missing MESSAGE_RLS_INTEGRATION=1 in ${name} ${script}`);
  }
  if (billingProof && !flags.includes('BILLING_RLS_INTEGRATION=1')) {
    throw new UnprovenSelector(`Missing BILLING_RLS_INTEGRATION=1 in ${name} ${script}`);
  }
  return files;
}

function pgWorkflowSelectors(workflow, roots, packageTargets, webTargets, onUnproven) {
  const job = workflow.jobs?.['e2e-gate'];
  const step = name =>
    provenWorkflowStep(
      workflow,
      'e2e-gate',
      name,
      "needs.validation-surface.outputs.run_broad == 'true'"
    );
  const prepare = step('Prepare E2E Database');
  const rls = step('RLS Integration Test');
  const prepared =
    [job?.needs].flat().includes('validation-surface') &&
    typeof prepare?.run === 'string' &&
    prepare.run.trimEnd() === prepareCommand &&
    prepare.env?.REQUIRE_JOURNAL_SCHEMA_PARITY === '1';
  const rlsRequired = ['REQUIRE_RLS_INTEGRATION', 'REQUIRE_RLS_COVERAGE'].every(
    key => rls?.env?.[key] === '1'
  );
  const selectors = [
    [
      'e2e-gate/RLS',
      () => {
        if (!prepared) throw new UnprovenSelector('Cannot prove the Prepare E2E Database step');
        if (
          rls?.run !== 'pnpm db:rls:test' ||
          !rlsRequired ||
          job.steps.indexOf(rls) <= job.steps.indexOf(prepare)
        ) {
          throw new UnprovenSelector('Cannot prove the RLS Integration Test step');
        }
        const run = roots?.['db:rls:test'];
        if (typeof run !== 'string') throw new UnprovenSelector('Missing db:rls:test selector');
        return run
          .split(' && ')
          .flatMap(command =>
            command === 'pnpm db:rls:test:staff-detail'
              ? webTargets(roots['db:rls:test:staff-detail'])
              : packageTargets(command)
          );
      },
    ],
    [
      'e2e-gate/journal-parity',
      () => {
        if (!prepared) throw new UnprovenSelector('Cannot prove the Prepare E2E Database step');
        return packageTargets(roots?.['db:journal:parity']);
      },
    ],
  ];
  return selectors.flatMap(([name, select]) => {
    try {
      return [{ name, files: select() }];
    } catch (error) {
      if (!(error instanceof UnprovenSelector) || !onUnproven) throw error;
      onUnproven(name, error);
      return [];
    }
  });
}

// Inventory the existing runners without executing or rewriting them.
export function protectedLanes(
  root,
  coverageCandidates = [],
  databaseFiles = [],
  onUnproven = null,
  env = process.env
) {
  const read = file => readFileSync(join(root, file), 'utf8');
  const manifest = (directory = '.') => JSON.parse(read(`${directory}/package.json`));
  let workflowSource;
  let workflow;
  try {
    workflowSource = readFileSync(join(root, workflowPath));
    workflow = loadWorkflow(workflowSource);
  } catch {
    onUnproven?.(workflowPath, new UnprovenSelector('Cannot read a valid checked-out workflow'));
    return [];
  }
  const roots = manifest()?.scripts ?? {};

  function packageTargets(command, ancestors = []) {
    const invocation = packageInvocation.exec(command);
    if (!invocation) throw new UnprovenSelector('Unsupported PG package selector');
    const [, name, script] = invocation;
    const selector = `${name} ${script}`;
    if (ancestors.includes(selector)) {
      throw new UnprovenSelector(
        `Recursive package selector: ${[...ancestors, selector].join(' -> ')}`
      );
    }
    const directory = `packages/${name}`;
    let pkg;
    try {
      pkg = manifest(directory);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new UnprovenSelector(`Missing package manifest for ${selector}`);
    }
    const run = pkg?.scripts?.[script];
    if (pkg?.name !== `@interdomestik/${name}` || typeof run !== 'string' || !run.trim()) {
      throw new UnprovenSelector(`Missing ${selector} selector`);
    }
    return run
      .split(' && ')
      .flatMap(part =>
        packageInvocation.test(part)
          ? packageTargets(part, [...ancestors, selector])
          : testArguments(part, name, script).map(file => `${directory}/${file}`)
      );
  }

  function webTargets(command) {
    const runner = 'scripts/run-staff-detail-rls.mjs';
    if (command !== `node ${runner}`) {
      throw new UnprovenSelector('Unsupported staff detail selector');
    }
    let source;
    try {
      source = read(runner);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      throw new UnprovenSelector(`Missing staff detail runner: ${runner}`);
    }
    const lines = source.split('\n').map(line => line.trim());
    const start = lines.indexOf('const child = spawn(');
    const prefix = [
      'const child = spawn(',
      'process.execPath,',
      '[',
      'vitest,',
      "'run',",
      "'--environment=node',",
      "'--maxWorkers=1',",
      "'--no-file-parallelism',",
      "'--testTimeout=30000',",
    ];
    const firstFile = start + prefix.length;
    const end = lines.indexOf('],', firstFile);
    if (
      start < 0 ||
      end <= firstFile ||
      !prefix.every((line, index) => line === lines[start + index])
    ) {
      throw new UnprovenSelector('Unsupported staff detail test selectors');
    }
    return lines.slice(firstFile, end).map(line => {
      const match = /^'(src\/[^']+\.test\.tsx?)',$/u.exec(line);
      if (!match) throw new UnprovenSelector('Unsupported staff detail test selector');
      return `apps/web/${match[1]}`;
    });
  }

  const lanes = pgWorkflowSelectors(workflow, roots, packageTargets, webTargets, onUnproven);
  const coverage = coverageTargets(root, workflow, roots, read, coverageCandidates);
  if (coverage.length) lanes.push({ name: 'unit/coverage', files: coverage });

  const contractCandidates = databaseFiles.filter(isContractTest);
  if (contractCandidates.length) {
    const selected = new Set(selectedAuditContracts(root, env));
    const files = contractCandidates.filter(file => selected.has(file));
    if (files.length) {
      const unproven = findUnprovenAuditWorkflow(root, env.BASE_SHA, workflowSource);
      if (unproven) {
        onUnproven?.(
          unproven,
          new UnprovenSelector('Cannot prove audit workflow matches the base')
        );
      } else {
        lanes.push({ name: 'audit/contracts', files });
      }
    }
  }

  const release = provenWorkflowStep(workflow, 'unit', 'Release Gate Unit Tests');
  const releaseCommand = roots['test:release-gate'];
  if (
    release?.run === 'pnpm test:release-gate' &&
    /^tsx --test(?: scripts\/release-gate\/[\w.-]+\.test\.ts)+$/u.test(releaseCommand)
  ) {
    const selected = new Set(releaseCommand.split(' ').slice(2));
    const files = databaseFiles.filter(file => selected.has(file));
    if (files.length) lanes.push({ name: 'unit/release-gate', files });
  }
  return lanes;
}
