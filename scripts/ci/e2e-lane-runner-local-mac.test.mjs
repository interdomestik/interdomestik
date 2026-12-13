import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import baseline from './fixtures/mk-gate-expected-skips.json' with { type: 'json' };
import { assertMkGateSkips } from './mk-gate-skip-report.mjs';

const runnerUrl = new URL('../run-e2e-lane.mjs', import.meta.url);
const head = 'a1'.repeat(20);

// Execute the runner with host preparation, Git and Playwright stubbed out.
const laneProbe = `
  import { registerHooks } from 'node:module';
  Object.defineProperty(process, 'platform', { value: process.env.TEST_PLATFORM });
  // Supply workflow values to the runner without applying executable settings to Node startup.
  Object.assign(process.env, JSON.parse(process.env.TEST_WORKFLOW_ENV ?? '{}'));
  delete process.env.TEST_WORKFLOW_ENV;
  const stubs = {
    'node:child_process': \`
      import assert from 'node:assert/strict';
      export function execFileSync(command, args, options) {
        assert.equal(process.platform, 'darwin');
        assert.notEqual(process.env.GITHUB_ACTIONS, 'true');
        assert.equal(command, '/usr/bin/git');
        assert.deepEqual(args, ['rev-parse', '--verify', 'HEAD']);
        assert.equal(options.encoding, 'utf8');
        return '${head}\\\\n';
      }
    \`,
    './ci/ensure-local-test-hosts.mjs': 'export async function ensureLocalTestHosts() {}',
    './ci/run-detached-command.mjs': \`
      import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
      import path from 'node:path';
      export async function runDetachedCommand(command, args, { cwd, env }) {
        if (command !== 'pnpm' || !(args.includes('playwright') || args.includes('e2e:smoke'))) return;
        const report = env.PLAYWRIGHT_JSON_OUTPUT_FILE ?? null;
        const evidenceLane = env.PW_EVIDENCE_LANE ?? null;
        const exitCode = args.includes(env.TEST_FAIL_ARG) ? 17 : 0;
        const selectionEnv = env.TEST_CAPTURE_SELECTION_ENV ? {
          CI: env.CI,
          GITHUB_ACTIONS: env.GITHUB_ACTIONS,
          E2E_LANE: env.E2E_LANE,
          PW_FAST_GATES: env.PW_FAST_GATES,
          PW_EVIDENCE_LANE: env.PW_EVIDENCE_LANE,
        } : undefined;
        console.log(JSON.stringify({ args, report, evidenceLane, ci: env.CI, selectionEnv }));
        if (env.TEST_MK_ROOT && args.includes('e2e/gate') && env.TEST_MK_REPORT !== undefined) {
          const file = path.join(cwd, 'apps/web/test-results/pr-gate/report.json');
          mkdirSync(path.dirname(file), { recursive: true });
          copyFileSync(env.TEST_MK_REPORT, file);
        }
        if (report && env.TEST_REPORT_ROOT) {
          const fixturePath = file => {
            const relative = path.relative(cwd, file);
            if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('output outside the worktree');
            return path.join(env.TEST_REPORT_ROOT, relative);
          };
          const outputArg = args.findLast(arg => arg.startsWith('--output='));
          const outputDir = fixturePath(
            outputArg?.slice('--output='.length) ?? path.join(cwd, 'apps/web/test-results/artifacts')
          );
          // Playwright clears the selected output directory before running tests.
          rmSync(outputDir, { recursive: true, force: true });
          mkdirSync(outputDir, { recursive: true });
          const attachments = [];
          if (exitCode) {
            const trace = path.join(outputDir, 'trace.zip');
            writeFileSync(trace, 'failed gate trace');
            attachments.push({ name: 'trace', contentType: 'application/zip', path: trace });
          }
          const suites = [{ specs: [{ tests: [{ results: [{ attachments }] }] }] }];
          const file = fixturePath(report);
          mkdirSync(path.dirname(file), { recursive: true });
          writeFileSync(file, JSON.stringify({ exitCode, suites }));
        }
        if (exitCode) throw Object.assign(new Error('fixture Playwright failure'), { exitCode });
      }
    \`,
  };
  registerHooks({
    load(url, context, nextLoad) {
      if (url === ${JSON.stringify(runnerUrl.href)} && process.env.TEST_RUNNER_SOURCE) {
        return { format: 'module', source: process.env.TEST_RUNNER_SOURCE, shortCircuit: true };
      }
      return nextLoad(url, context);
    },
    resolve(specifier, context, nextResolve) {
      return nextResolve(Object.hasOwn(stubs, specifier)
        ? 'data:text/javascript,' + encodeURIComponent(stubs[specifier])
        : specifier, context);
    },
  });
`;

const preload = `data:text/javascript,${encodeURIComponent(laneProbe)}`;

const mkReportFixture = {
  errors: [],
  suites: Object.entries(baseline.tests).map(([file, paths]) => {
    const suite = { title: file, specs: [], suites: [] };
    const skipPaths = new Set((baseline.skipped[file] ?? []).map(titles => JSON.stringify(titles)));
    for (const titles of paths) {
      const title = titles.at(-1);
      let parent = suite;
      for (const part of titles.slice(0, -1)) {
        let nested = parent.suites.find(child => child.title === part);
        if (!nested) {
          nested = { title: part, specs: [], suites: [] };
          parent.suites.push(nested);
        }
        parent = nested;
      }
      const skipped = skipPaths.has(JSON.stringify(titles));
      const expectedStatus = skipped ? 'skipped' : 'passed';
      parent.specs.push({
        file,
        title,
        tests: [
          {
            projectName: 'gate-mk-mk',
            status: skipped ? 'skipped' : 'expected',
            expectedStatus,
            results: [{ status: expectedStatus }],
          },
        ],
      });
    }
    return suite;
  }),
};
const legalFile = 'gate/member-legal-acceptance.spec.ts';
const skippedFile = 'gate/acq2b2-activation-invite.spec.ts';
const fileSuite = (report, file) => report.suites.find(suite => suite.title === file);

function probeLane(
  lane,
  {
    platform = 'darwin',
    hosted = false,
    ci,
    env = {},
    mkReport = JSON.stringify(mkReportFixture),
  } = {}
) {
  const mkRoot =
    lane === 'pr-mk-contract' && hosted
      ? mkdtempSync(path.join(tmpdir(), 'mk-lane-report-'))
      : null;
  const runnerPath = fileURLToPath(runnerUrl);
  if (mkRoot) {
    const source = env.TEST_RUNNER_SOURCE ?? readFileSync(runnerPath, 'utf8');
    const runnerSource = source.replace(
      "const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');",
      'const rootDir = process.env.TEST_MK_ROOT;'
    );
    assert.notEqual(runnerSource, source);
    const reportPath = path.join(mkRoot, 'playwright-fixture.json');
    if (mkReport !== null) writeFileSync(reportPath, mkReport);
    env = {
      ...env,
      TEST_RUNNER_SOURCE: runnerSource,
      TEST_MK_ROOT: mkRoot,
      TEST_MK_REPORT: mkReport === null ? undefined : reportPath,
    };
  }
  let result;
  try {
    result = spawnSync(process.execPath, ['--import', preload, runnerPath, lane], {
      encoding: 'utf8',
      env: {
        PATH: process.env.PATH,
        TEST_PLATFORM: platform,
        GITHUB_ACTIONS: hosted ? 'true' : undefined,
        CI: ci,
        SKIP_DOCKER_DOCTOR: '1',
        BETTER_AUTH_SECRET: 'fixture-value-for-lane-contract-tests-only',
        ...env,
      },
    });
  } finally {
    if (mkRoot) rmSync(mkRoot, { recursive: true, force: true });
  }
  const invocations = result.stdout
    .split('\n')
    .filter(line => line.startsWith('{'))
    .map(JSON.parse);
  return { ...result, invocations };
}

test('only the local Mac full gate uses a cap of 10', () => {
  const macLanes = {
    state: [1],
    gate: [1, 10],
    pr: [1, 1],
    'pr-ks': [1, 1],
    'pr-mk-contract': [1, 1],
    'pr-smoke': [null],
    'gate-fast': [1],
    'pr-fast': [1],
    merge: [null],
    'merge-fast': [null],
    'smoke-ida': [1],
    ks: [1],
    mk: [1],
    'ks-fast': [1],
    'mk-fast': [1],
    'front-door': [1],
  };
  const cases = [
    ...Object.entries(macLanes).map(([lane, caps]) => ({ lane, caps, platform: 'darwin' })),
    { lane: 'gate', caps: [1, 1], platform: 'darwin', hosted: true },
    { lane: 'gate', caps: [1, 1], platform: 'linux' },
  ];
  for (const { lane, caps, platform, hosted } of cases) {
    const label = `${lane} (${platform}${hosted ? ', hosted' : ''})`;
    const result = probeLane(lane, { platform, hosted });
    assert.equal(result.status, 0, `${label}: ${result.stderr}`);
    const expected = caps.map(cap => (cap === null ? [] : [`--max-failures=${cap}`]));
    const actual = result.invocations.map(({ args }) =>
      args.filter(arg => /^--max-failures(?:=|$)|^-x$/.test(arg))
    );
    assert.deepEqual(actual, expected, label);
  }
});

const playwrightCommand = ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test'];
const setupProjects = ['e2e/setup.state.spec.ts', '--project=setup-ks', '--project=setup-mk'];
const gateProjects = ['--project=gate-ks-sq', '--project=gate-mk-mk'];
const gatePaths = ['e2e/gate', 'e2e/security'];
const smokeCommand = ['--filter', '@interdomestik/web', 'run', 'e2e:smoke'];
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const strictArgs = [
  '--workers=1',
  '--max-failures=1',
  '--trace=retain-on-failure',
  '--reporter=line',
];

function selectionArgs(args) {
  // Keep config, project, file, tag and worker selectors. These options only change reporting,
  // retries or how soon an already-red run stops.
  const options = args.filter(
    arg => !/^--(?:max-failures|trace|reporter|output|retries)=/u.test(arg)
  );
  // The M4 wrapper appends --workers even when the hosted lane puts it before --project.
  return [
    ...options.filter(arg => !arg.startsWith('--workers=')),
    ...options.filter(arg => arg.startsWith('--workers=')),
  ];
}

const read = file => readFileSync(path.join(repoRoot, file), 'utf8');

function hostedEnv(workflow, job, step, matrix) {
  const env = { GITHUB_ACTIONS: 'true' };
  for (const scope of [workflow.env, job.env, step.env]) {
    const resolved = Object.entries(scope ?? {}).map(([key, raw]) => {
      const value = String(raw);
      const expression =
        value.startsWith('${{') && value.endsWith('}}') ? value.slice(3, -2).trim() : '';
      if (!expression || /[\r\n\u2028\u2029]/u.test(expression)) {
        assert.ok(!value.includes('${{'), `unsupported E2E workflow env for ${key}`);
        return [key, value];
      }
      const reference = expression.match(/^(env|matrix)\.(\w+)$/u);
      if (reference) {
        const source = reference[1] === 'env' ? env : matrix;
        assert.ok(Object.hasOwn(source, reference[2]), `missing E2E workflow env for ${key}`);
        return [key, String(source[reference[2]])];
      }
      // The probe has no GitHub credentials. Supply the workflow's literal local defaults.
      const fallback = expression.match(/^secrets\.\w+ \|\| '([^']+)'$/u);
      if (fallback) return [key, fallback[1]];
      assert.equal(expression, 'github.event.pull_request.head.sha || github.sha');
      return [key, head];
    });
    Object.assign(env, Object.fromEntries(resolved));
  }
  return env;
}

function parityLanes(runnerSource) {
  const workflow = yaml.load(read('.github/workflows/e2e-pr.yml'));
  const job = workflow.jobs['e2e-runner'];
  const gateStep = job.steps.find(step => step.name === 'Run PR E2E Gate');
  assert.equal(gateStep.run, 'node scripts/run-e2e-lane.mjs "$E2E_LANE"');
  const mk = job.strategy.matrix.include.find(leg => leg.lane === 'gate-mk-contract');
  assert.equal(mk?.kind, 'gate');
  assert.equal(gateStep.if, "matrix.kind == 'gate'");
  const smokeStep = job.steps.find(step => step.name === 'Run PR Smoke E2E');
  assert.equal(smokeStep.if, "matrix.kind == 'smoke'");
  assert.equal(smokeStep.run, 'node scripts/run-e2e-lane.mjs pr-smoke');
  const smokeMatrix = job.strategy.matrix.include.find(leg => leg.kind === 'smoke');
  assert.ok(smokeMatrix);

  const { scripts } = JSON.parse(read('package.json'));
  for (const lane of ['gate', 'smoke']) {
    assert.equal(scripts[`e2e:${lane}`], `node scripts/run-e2e-lane.mjs ${lane}`);
    for (const verify of ['pr:verify', 'pr:verify:m4']) {
      assert.ok(
        scripts[verify]
          .split(' && ')
          .includes(`node scripts/run-with-default-db-url.mjs pnpm e2e:${lane}`),
        `${verify} must run e2e:${lane}`
      );
    }
  }

  function runsFor(lane, workflowEnv) {
    const result = probeLane(lane, {
      ...(workflowEnv && { platform: 'linux', hosted: true }),
      env: {
        TEST_WORKFLOW_ENV: workflowEnv && JSON.stringify(workflowEnv),
        TEST_CAPTURE_SELECTION_ENV: '1',
        TEST_RUNNER_SOURCE: runnerSource,
      },
    });
    assert.equal(result.status, 0, `${lane}: ${result.stderr}`);
    return result.invocations.map(({ args, selectionEnv }) => ({
      args: selectionArgs(args),
      env: selectionEnv,
    }));
  }

  const gateEnv = hostedEnv(workflow, job, gateStep, mk);
  assert.ok(gateEnv.E2E_LANE, 'the hosted gate step must resolve E2E_LANE');
  assert.equal(gateEnv.E2E_LANE, mk.script_lane);
  assert.equal(gateEnv.PW_EVIDENCE_LANE, mk.report_lane);
  const [m4Setup, m4Gate, ...extraLocal] = runsFor('gate');
  assert.ok(m4Setup && m4Gate && extraLocal.length === 0);
  assert.ok(m4Gate.args.includes('--project=gate-mk-mk'));
  const gateRuns = runsFor(gateEnv.E2E_LANE, gateEnv);
  assert.deepEqual(
    gateRuns.map(run => run.args),
    [m4Setup.args, m4Gate.args.filter(arg => arg !== '--project=gate-ks-sq')]
  );
  for (const [index, run] of gateRuns.entries()) {
    assert.equal(run.env.CI, gateEnv.CI);
    assert.equal(run.env.E2E_LANE, gateEnv.E2E_LANE);
    assert.equal(run.env.PW_EVIDENCE_LANE, gateEnv.PW_EVIDENCE_LANE);
    assert.equal(run.env.GITHUB_ACTIONS, 'true');
    assert.equal(run.env.PW_FAST_GATES, String(index));
  }

  const localSmoke = runsFor('smoke');
  assert.deepEqual(
    localSmoke.map(run => run.args),
    [[...smokeCommand, '--workers=1']]
  );
  const smoke = JSON.parse(read('apps/web/package.json')).scripts['e2e:smoke'];
  const [command, verb, ...smokeArgs] = smoke.match(/"[^"]*"|\S+/gu);
  assert.deepEqual([command, verb], ['playwright', 'test']);
  const smokeEnv = hostedEnv(workflow, job, smokeStep, smokeMatrix);
  assert.equal(smokeEnv.PW_EVIDENCE_LANE, smokeMatrix.report_lane);
  const smokeRuns = runsFor('pr-smoke', smokeEnv);
  assert.deepEqual(
    smokeRuns.map(run => run.args),
    [[...playwrightCommand, ...selectionArgs(smokeArgs.map(arg => arg.replace(/^"|"$/gu, '')))]]
  );

  assert.equal(smokeRuns[0].env.CI, smokeEnv.CI);
  assert.equal(smokeRuns[0].env.PW_EVIDENCE_LANE, smokeEnv.PW_EVIDENCE_LANE);
}

test('hosted and M4 select the same MK gate, security and smoke cases', () => {
  parityLanes();
});

test('MK parity rejects a hosted project selector conditional on workflow E2E_LANE', () => {
  const original = read('scripts/run-e2e-lane.mjs');
  const fixture = original.replace(
    "'pr-mk-contract': gateLane([mkMk], true)",
    "'pr-mk-contract': gateLane([process.env.E2E_LANE === 'pr-mk-contract' ? mkContract : mkMk], true)"
  );
  assert.notEqual(fixture, original);
  assert.throws(() => parityLanes(fixture), /\+[^+\r\n\u2028\u2029]*--project=gate-mk-contract/u);
});

test('hosted MK gate rejects a different skipped test set in the Playwright report', () => {
  const report = structuredClone(mkReportFixture);
  const [formerlySkipped] = fileSuite(report, skippedFile).suites[0].specs;
  const [newlySkipped] = fileSuite(report, legalFile).specs;
  [formerlySkipped.tests, newlySkipped.tests] = [newlySkipped.tests, formerlySkipped.tests];
  const result = probeLane('pr-mk-contract', {
    hosted: true,
    ci: '1',
    env: { PW_EVIDENCE_LANE: 'pr-gate' },
    mkReport: JSON.stringify(report),
  });
  assert.equal(result.invocations.length, 2);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MK gate skips differ from the M4 baseline/u);
  assert.doesNotMatch(result.stderr, /MK gate tests differ/u);
  assert.match(result.stderr, /\+ .*a new member records both attestations/u);
  assert.match(result.stderr, /- .*an approved cash member sets a password/u);
});

test('hosted MK gate rejects a passing test hidden from registration', () => {
  const report = structuredClone(mkReportFixture);
  const suite = fileSuite(report, legalFile);
  const [removed] = suite.specs.splice(0, 1);
  assert.equal(removed.tests[0].status, 'expected');
  const result = probeLane('pr-mk-contract', { hosted: true, mkReport: JSON.stringify(report) });
  assert.equal(result.invocations.length, 2);
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /MK gate tests differ from the M4 baseline/u);
  assert.doesNotMatch(result.stderr, /MK gate skips differ/u);
  assert.match(
    result.stderr,
    /- .*member-legal-acceptance\.spec\.ts › a new member records both attestations/u
  );
  assert.match(result.stderr, /--write-baseline <report\.json>/u);
});

test('MK baseline writer refuses CI before opening the report', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'mk-baseline-ci-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const script = fileURLToPath(new URL('./mk-gate-skip-report.mjs', import.meta.url));
  const report = path.join(directory, 'missing-report.json');
  for (const env of [{ GITHUB_ACTIONS: 'true' }, { CI: '1' }]) {
    const result = spawnSync(process.execPath, [script, '--write-baseline', report], {
      encoding: 'utf8',
      env,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /--write-baseline is disabled in CI/u);
  }
});

test('MK report rejects an extra test labelled expected whose only attempt skipped', () => {
  const report = structuredClone(mkReportFixture);
  const suite = fileSuite(report, legalFile);
  const extra = structuredClone(suite.specs[0]);
  extra.title = 'extra skipped attempt';
  extra.tests[0].results[0].status = 'skipped';
  suite.specs.push(extra);
  assert.throws(
    () => assertMkGateSkips(report),
    /Inconsistent MK gate test result: .*extra skipped attempt/u
  );
  extra.tests[0].results[0].status = 'passed';
  assert.throws(
    () => assertMkGateSkips(report),
    /MK gate tests differ from the M4 baseline\n\+ .*extra skipped attempt/u
  );
});

test('MK report rejects a baseline skip whose only attempt passed', () => {
  const report = structuredClone(mkReportFixture);
  fileSuite(report, skippedFile).suites[0].specs[0].tests[0].results[0].status = 'passed';
  assert.throws(
    () => assertMkGateSkips(report),
    /Inconsistent MK gate test result: .*activation-invite/u
  );
});

test('MK report enforces the expected failure and flaky retry sequences', () => {
  for (const [status, expectedStatus, attempts, consistent] of [
    ['expected', 'failed', ['failed'], true],
    ['expected', 'failed', ['passed'], false],
    ['expected', 'passed', ['failed', 'passed'], false],
    ['flaky', 'passed', ['failed', 'passed'], true],
    ['flaky', 'passed', ['timedOut', 'passed'], true],
    ['flaky', 'passed', ['passed'], false],
    ['flaky', 'passed', ['passed', 'failed'], false],
    ['flaky', 'failed', ['failed', 'passed'], false],
  ]) {
    const report = structuredClone(mkReportFixture);
    fileSuite(report, legalFile).specs[0].tests[0] = {
      projectName: 'gate-mk-mk',
      status,
      expectedStatus,
      results: attempts.map(attempt => ({ status: attempt })),
    };
    if (consistent) assertMkGateSkips(report);
    else assert.throws(() => assertMkGateSkips(report), /Inconsistent MK gate test result/u);
  }
});

test('hosted MK gate refuses missing, invalid and empty Playwright reports', () => {
  for (const [mkReport, error] of [
    [null, /ENOENT/u],
    ['', /JSON/u],
    ['no json', /JSON/u],
    ['{"errors":[],"suites":[]}', /Empty MK gate report/u],
  ]) {
    const result = probeLane('pr-mk-contract', {
      hosted: true,
      ci: '1',
      env: { PW_EVIDENCE_LANE: 'pr-gate' },
      mkReport,
    });
    assert.equal(result.invocations.length, 2);
    assert.equal(result.status, 1);
    assert.match(result.stderr, error);
  }
});

test('hosted and Linux setup, gate and smoke preserve their existing arguments', () => {
  const cases = [
    { platform: 'darwin', hosted: true },
    { platform: 'linux', hosted: true },
    { platform: 'linux', hosted: false },
  ];
  const setup = [...playwrightCommand, ...setupProjects, ...strictArgs];
  const gate = [...playwrightCommand, ...gatePaths, ...strictArgs, ...gateProjects];
  const hostedSmoke = [
    ...playwrightCommand,
    '--grep',
    '@smoke',
    '--project=ks-sq',
    '--project=mk-mk',
    '--workers=1',
  ];
  for (const { platform, hosted } of cases) {
    for (const [lane, expected] of Object.entries({
      state: [setup],
      gate: [setup, gate],
      smoke: [smokeCommand],
      'pr-smoke': [hostedSmoke],
    })) {
      const result = probeLane(lane, { platform, hosted, ci: 'true' });
      const label = `${lane} (${platform}, hosted=${hosted})`;
      assert.equal(result.status, 0, `${label}: ${result.stderr}`);
      assert.deepEqual(
        result.invocations,
        expected.map(args => ({ args, report: null, evidenceLane: null, ci: 'true' })),
        label
      );
    }
  }
});

test('local Mac setup, full gate and smoke use zero retries and one worker with any CI value', () => {
  const localArgs = ['--retries=0', '--workers=1', '--reporter=line,json'];
  const setup = [
    ...playwrightCommand,
    ...setupProjects,
    '--max-failures=1',
    '--trace=retain-on-failure',
    ...localArgs,
  ];
  const gate = [
    ...playwrightCommand,
    ...gatePaths,
    '--max-failures=10',
    '--trace=retain-on-failure',
    ...gateProjects,
    ...localArgs,
  ];
  const reportRoot = path.join(repoRoot, '.tmp/playwright/local-mac', head);
  for (const ci of ['', 'true', 'false']) {
    const paths = [];
    for (const [lane, expected] of Object.entries({
      state: [setup],
      gate: [setup, gate],
      smoke: [[...smokeCommand, ...localArgs]],
    })) {
      const result = probeLane(lane, { ci, env: { PW_EVIDENCE_LANE: 'pr-gate' } });
      assert.equal(result.status, 0, `${lane}: ${result.stderr}`);
      assert.equal(result.invocations.length, expected.length, lane);
      for (const [
        index,
        { args, report, evidenceLane, ci: actualCi },
      ] of result.invocations.entries()) {
        assert.equal(actualCi, ci);
        assert.ok(path.isAbsolute(report), lane);
        const invocationDir = path.dirname(report);
        const name = lane === 'gate' && index === 0 ? 'state' : lane;
        assert.equal(path.basename(report), 'report.json');
        assert.equal(path.dirname(invocationDir), reportRoot);
        assert.equal(evidenceLane, 'default');
        assert.ok(path.basename(invocationDir).startsWith(`${name}-`), lane);
        assert.deepEqual(
          args,
          [...expected[index], `--output=${path.join(invocationDir, 'artifacts')}`],
          lane
        );
        paths.push(report);
      }
    }
    assert.equal(new Set(paths).size, paths.length);
  }
});

test('a failed local Mac gate keeps its report, trace and status through follow-up smoke', t => {
  const temp = mkdtempSync(path.join(tmpdir(), 'e2e-lane-reports-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const env = { TEST_REPORT_ROOT: temp };
  const gate = probeLane('gate', { env: { ...env, TEST_FAIL_ARG: gateProjects[0] } });
  assert.equal(gate.status, 17, gate.stderr);
  const smoke = probeLane('smoke', { env });
  assert.equal(smoke.status, 0, smoke.stderr);
  const gateReport = gate.invocations[1].report;
  const smokeReport = smoke.invocations[0].report;
  assert.notEqual(gateReport, smokeReport);
  const readReport = report =>
    JSON.parse(readFileSync(path.join(temp, path.relative(repoRoot, report)), 'utf8'));
  const failed = readReport(gateReport);
  assert.equal(failed.exitCode, 17);
  const { attachments } = failed.suites[0].specs[0].tests[0].results[0];
  const trace = attachments.find(attachment => attachment.name === 'trace');
  assert.ok(trace, 'the failed gate report must reference a trace');
  assert.equal(readFileSync(trace.path, 'utf8'), 'failed gate trace');
  assert.equal(readReport(smokeReport).exitCode, 0);
  assert.ok(!existsSync(path.join(temp, 'apps/web/test-results')));
});
