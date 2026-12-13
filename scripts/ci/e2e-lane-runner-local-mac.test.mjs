import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { assertSkipParity } from './e2e-skip-parity.mjs';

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
      import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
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
          PLAYWRIGHT_JSON_OUTPUT_FILE: env.PLAYWRIGHT_JSON_OUTPUT_FILE,
          NEXT_PUBLIC_BILLING_TEST_MODE: env.NEXT_PUBLIC_BILLING_TEST_MODE,
        } : undefined;
        console.log(JSON.stringify({ args, report, evidenceLane, ci: env.CI, selectionEnv }));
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

function probeLane(lane, { platform = 'darwin', hosted = false, ci, env = {} } = {}) {
  const result = spawnSync(
    process.execPath,
    ['--import', preload, fileURLToPath(runnerUrl), lane],
    {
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
    }
  );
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
      const expression = value.match(/^\$\{\{\s*(.*?)\s*\}\}$/u)?.[1];
      if (!expression) {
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
      env: { ...workflowEnv, ...selectionEnv },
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

  return [
    ['setup', 'setup-mk', m4Setup, gateRuns[0]],
    ['gate', 'gate-mk-mk', m4Gate, gateRuns[1]],
    ['smoke', 'setup-mk', localSmoke[0], smokeRuns[0]],
    ['smoke', 'mk-mk', localSmoke[0], smokeRuns[0]],
  ].map(([phase, project, local, hosted]) => ({
    phase,
    local: { project, env: local.env },
    hosted: { project, env: hosted.env },
  }));
}

function paritySources() {
  const sources = new Map();
  for (const file of globSync('apps/web/e2e/**/*.{ts,tsx,js,jsx,mts,cts,mjs,cjs}', {
    cwd: repoRoot,
  })) {
    const text = read(file);
    const relative = file.slice('apps/web/e2e/'.length);
    const phases = [];
    if (!relative.endsWith('.spec.ts')) phases.push('setup', 'gate', 'smoke');
    if (relative === 'setup.state.spec.ts') phases.push('setup', 'smoke');
    if (/^(gate|security)\//u.test(relative)) phases.push('gate');
    if (text.includes('@smoke')) phases.push('smoke');
    sources.set(file, { text, phases });
  }
  return sources;
}

test('hosted and M4 select the same MK gate, security and smoke cases', () => {
  assertSkipParity(paritySources(), parityLanes());
});

test('MK parity rejects a hosted-only skip injected into a fixture copy', () => {
  const sources = paritySources();
  const file = 'apps/web/e2e/gate/member-legal-acceptance.spec.ts';
  const original = sources.get(file);
  const text = original.text.replace(
    "testInfo.project.name !== 'gate-mk-mk',",
    'testInfo.project.name !== \'gate-mk-mk\' || process.env.GITHUB_ACTIONS === "true",'
  );
  assert.notEqual(text, original.text);
  sources.set(file, { ...original, text });
  assert.throws(
    () => assertSkipParity(sources, parityLanes()),
    /member-legal-acceptance\.spec\.ts:\d+: hosted MK skip\/registration differs/
  );
});

test('MK parity rejects a hosted project selector conditional on workflow E2E_LANE', () => {
  const original = read('scripts/run-e2e-lane.mjs');
  const fixture = original.replace(
    "'pr-mk-contract': gateLane([mkMk], true)",
    "'pr-mk-contract': gateLane([process.env.E2E_LANE === 'pr-mk-contract' ? mkContract : mkMk], true)"
  );
  assert.notEqual(fixture, original);
  assert.throws(() => parityLanes(fixture), /\+.*--project=gate-mk-contract/u);
});

test('MK parity follows lane-dependent describe and fixme conditions in E2E support', () => {
  const lanes = parityLanes();
  const fixture = 'apps/web/e2e/fixtures/selection.fixture.ts';
  const support = 'apps/web/e2e/gate/test/selection.ts';
  const cases = [
    `if (hosted) test.describe.skip('suite', () => {});`,
    `(hosted ? test.describe.skip : test.describe)('suite', () => {});`,
    `test.fixme(hosted, 'hosted-only skip');`,
    `test.skip(() => hosted, 'hosted-only callback');`,
  ];
  for (const source of cases) {
    const sources = new Map([
      [
        fixture,
        {
          phases: ['gate'],
          text: `const { PW_EVIDENCE_LANE } = process.env;
          export const hosted = PW_EVIDENCE_LANE === 'pr-gate';`,
        },
      ],
      [
        support,
        {
          phases: ['gate'],
          text: `import { hosted } from '../../fixtures/selection.fixture';
          ${source}`,
        },
      ],
    ]);
    assert.throws(
      () => assertSkipParity(sources, lanes),
      /gate\/test\/selection\.ts:\d+: hosted MK skip\/registration differs/
    );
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
