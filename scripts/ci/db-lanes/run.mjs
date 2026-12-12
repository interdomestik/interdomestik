import { requiredSelectors } from '../pool-proof/contracts.mjs';
import { execute } from '../pool-proof/run.mjs';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { runParallel } from '../contract-test-shards.mjs';
import { vitestProjects } from './coverage-lane.mjs';
import { checkExecution, nodeExecution, readExecution } from './execution.mjs';
import {
  advisoryStaffRlsLane,
  pilotContractFiles,
  repoRoot,
  repositoryInventory,
} from './inventory.mjs';

const database = join(repoRoot, 'packages/database');
const inventory = repositoryInventory();
const affected = new Set(requiredSelectors());
const filesIn = lane => inventory.filter(row => row.lanes.includes(lane)).map(row => row.file);
const integrationFlags = {
  'packages/domain-claims': { MESSAGE_RLS_INTEGRATION: '1' },
  'packages/domain-membership-billing': { BILLING_RLS_INTEGRATION: '1', RUN_DUNNING_POSTGRES: '1' },
};
function record(lane, files, report, started) {
  const errors = checkExecution(files, report);
  console.log(JSON.stringify({ lane, elapsedMs: Date.now() - started, ...report, errors }));
  if (errors.length) process.exitCode = 1;
}

async function runNode(lane, cwd = database) {
  const files = filesIn(lane);
  const started = Date.now();
  const monitored = files.filter(file => lane === 'advisory/node-pg' && affected.has(file));
  const ordinary = files.filter(file => !monitored.includes(file));
  const output = { complete: files.length > 0, files: [] };
  if (monitored.length) {
    const result = await execute(
      ['tsx', '--test', ...monitored.map(file => join(repoRoot, file))],
      cwd,
      { ...process.env, REQUIRE_RLS_POOL_OF_ONE: '1' }
    );
    output.files.push(...result.files);
    output.complete &&= result.complete;
  }
  if (ordinary.length) {
    const loader = createRequire(join(cwd, 'package.json')).resolve('tsx');
    process.chdir(cwd);
    const result = await nodeExecution(repoRoot, ordinary, ['--import', loader]);
    output.files.push(...result.files);
    output.complete &&= result.complete;
  }
  record(lane, files, output, started);
}

async function runAdvisoryTooling() {
  const contracts = new Set(filesIn('advisory/contracts'));
  if (contracts.size) {
    const select = files => files.filter(file => contracts.has(file));
    const testArgs = [
      '--test-reporter=spec',
      '--test-reporter-destination=stdout',
      `--test-reporter=${join(import.meta.dirname, 'contract-reporter.mjs')}`,
      '--test-reporter-destination=stderr',
    ];
    if ((await runParallel({ root: repoRoot, select, testArgs })) !== 0) process.exitCode = 1;
  }
  if (filesIn('advisory/release-gate').length) {
    await runNode('advisory/release-gate', repoRoot);
  }
}

async function runVitest(lane, batches) {
  const files = filesIn(lane);
  const started = Date.now();
  const report = { complete: batches.length > 0, files: [] };
  const temp = mkdtempSync(join(tmpdir(), 'db-lanes-vitest-'));
  async function runBatch({ project, selected, options = [], fixtureEnv = {} }, index) {
    if (!fixtureEnv) {
      report.complete = false;
      return;
    }
    const filename = join(temp, `${index}.json`);
    const cwd = join(repoRoot, project);
    if (
      fixtureEnv.S8_STAFF_DETAIL_DB_PROOF ||
      fixtureEnv.REQUIRE_PILOT_SALES_CONTRACT ||
      selected.some(file => affected.has(file))
    ) {
      const result = await execute(
        [
          'vitest',
          'run',
          '--no-file-parallelism',
          ...options,
          ...selected.map(file => relative(cwd, join(repoRoot, file))),
        ],
        cwd,
        {
          ...process.env,
          ...integrationFlags[project],
          ...fixtureEnv,
          REQUIRE_RLS_POOL_OF_ONE: '1',
        }
      );
      report.files.push(...result.files);
      report.complete &&= result.complete;
      return;
    }
    const result = spawnSync(
      process.execPath,
      [
        join(cwd, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--no-file-parallelism',
        '--retry=0',
        ...options,
        '--reporter',
        join(import.meta.dirname, 'vitest-reporter.mjs'),
        ...selected.map(file => relative(cwd, join(repoRoot, file))),
      ],
      {
        cwd,
        stdio: 'ignore',
        env: {
          ...process.env,
          ...integrationFlags[project],
          ...fixtureEnv,
          DB_LANES_ROOT: repoRoot,
          DB_LANES_REPORT: filename,
        },
      }
    );
    try {
      const group = readExecution(filename);
      report.complete &&= result.status === 0 && group.complete;
      report.files.push(...group.files);
    } catch (error) {
      console.error(`${project}: ${error.message}`);
      report.complete = false;
    }
  }
  try {
    await batches.reduce(
      (done, batch, index) => done.then(() => runBatch(batch, index)),
      Promise.resolve()
    );
  } finally {
    rmSync(temp, { force: true, recursive: true });
  }
  record(lane, files, report, started);
}

async function provisionRuntimeUrl(adminUrl) {
  const { describeRuntimeRoleFailure, provisionE2eRuntimeRole } =
    await import('../../e2e-runtime-role.mjs');
  try {
    return await provisionE2eRuntimeRole({ adminUrl });
  } catch (error) {
    console.error(`Advisory restricted role setup failed: ${describeRuntimeRoleFailure(error)}`);
    return null;
  }
}

async function runPgVitest(adminUrl) {
  const lane = 'advisory/vitest-pg';
  const files = filesIn(lane);
  const ordinary = files.filter(file => !pilotContractFiles.has(file));
  const pilot = files.filter(file => pilotContractFiles.has(file));
  const staff = filesIn(advisoryStaffRlsLane);
  const runtimeUrl = pilot.length || staff.length ? await provisionRuntimeUrl(adminUrl) : null;
  const batches = [
    ordinary.filter(f => affected.has(f)),
    ordinary.filter(f => !affected.has(f)),
  ].flatMap(group =>
    Array.from(vitestProjects(group), ([project, selected]) => ({
      project,
      selected,
    }))
  );
  if (pilot.length) {
    batches.push({
      project: 'apps/web',
      selected: pilot,
      fixtureEnv: runtimeUrl && {
        DATABASE_URL_RLS: runtimeUrl,
        BETTER_AUTH_CONTRACT_DATABASE_URL: adminUrl,
        DIFFERENT_EMAIL_RECOVERY_DATABASE_URL: adminUrl,
        REQUIRE_PILOT_SALES_CONTRACT: '1',
        PILOT_SALES_CONTRACT_DATABASE_URL: adminUrl,
        PILOT_SALES_CONTRACT_DATABASE_URL_RLS: runtimeUrl,
        REQUIRE_PUBLIC_INTAKE_CONTRACT: '1',
        PILOT_INTAKE_CONTRACT_DATABASE_URL: adminUrl,
        PILOT_INTAKE_CONTRACT_DATABASE_URL_RLS: runtimeUrl,
        REQUIRE_PILOT_IDENTITY_CONTRACT: '1',
      },
    });
  }
  await runVitest(lane, batches);
  if (staff.length === 0) return;
  const staffBatch = {
    project: 'apps/web',
    selected: staff,
    options: ['--environment=node', '--maxWorkers=1', '--testTimeout=30000'],
    fixtureEnv: runtimeUrl && {
      E2E_DATABASE_URL: adminUrl,
      DATABASE_URL_RLS: runtimeUrl,
      DB_MAX_CONNECTIONS: '1',
      S8_STAFF_DETAIL_DB_PROOF: '1',
      S8_STAFF_DETAIL_RUN_TOKEN: randomBytes(8).toString('hex'),
    },
  };
  await runVitest(advisoryStaffRlsLane, [staffBatch]);
}

if (process.argv[2] === 'unit') {
  for (const key of Object.keys(process.env)) {
    if (key.includes('DATABASE_URL') || /^(?:PG|DB_)/u.test(key)) delete process.env[key];
  }
  await runNode('advisory/node-unit');
  await runAdvisoryTooling();
} else if (process.argv[2] === 'pg') {
  // These fixtures include writers. Use only the disposable CI service.
  if (
    process.env.CI !== 'true' ||
    process.env.DATABASE_URL !==
      'postgresql://postgres:postgres@127.0.0.1:5432/interdomestik_test' ||
    process.env.DATABASE_URL_RLS ||
    process.env.E2E_DATABASE_URL ||
    process.env.E2E_SERVER_DATABASE_URL_RLS
  ) {
    throw new Error(
      'Database lane requires the disposable CI service and its fixture configuration'
    );
  }
  process.env.REQUIRE_RLS_INTEGRATION = '1';
  process.env.REQUIRE_RLS_COVERAGE = '1';
  process.env.REQUIRE_DOMAIN_EVENT_RELAY_SQL_PROOF = '1';
  await runNode('advisory/node-pg');
  await runPgVitest(process.env.DATABASE_URL);
} else {
  throw new Error('Expected database lane mode: unit or pg');
}
