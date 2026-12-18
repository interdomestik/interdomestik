import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { head, probeLane } from './e2e-lane-runner-test-fixture.mjs';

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

test('parallel Mac uses exactly the serial projects, paths, caps, workers, retries and report settings', () => {
  const env = { VERIFY_PARALLEL: '1' };
  const ordinary = probeLane('gate').invocations;
  const normalize = args => args.filter(arg => !arg.startsWith('--output='));
  for (const mode of ['gate', 'verify-parallel']) {
    const result = probeLane(mode, { env });
    assert.equal(result.status, 0, result.stderr);
    const invocations = result.invocations;
    assert.equal(new Set(invocations.map(call => call.report)).size, invocations.length);
    const discovery = invocations[2];
    assert.ok(discovery.report.includes('/discover-'));
    assert.ok(discovery.args.includes('--list'));
    assert.deepEqual(
      normalize(discovery.args).filter(arg => arg !== '--list'),
      normalize(ordinary[1].args)
    );
    const calls = invocations.filter(call => !call.args.includes('--list'));
    assert.equal(calls.length, mode === 'gate' ? 4 : 5);
    assert.equal(invocations.length, calls.length + 1);
    for (const [index, project] of ['setup-ks', 'setup-mk', 'gate-ks-sq', 'gate-mk-mk'].entries()) {
      const call = calls[index];
      assert.equal(call.project, project);
      assert.equal(call.command, 'pnpm');
      const expected = normalize(ordinary[Math.floor(index / 2)].args).filter(
        arg => !arg.startsWith('--project=') || arg === '--project=' + project
      );
      assert.deepEqual(normalize(call.args), expected);
      assert.ok(
        call.args.includes('--output=' + path.join(path.dirname(call.report), 'artifacts'))
      );
    }
    if (mode === 'verify-parallel') {
      assert.deepEqual(
        normalize(calls.at(-1).args),
        normalize(probeLane('smoke').invocations[0].args)
      );
    }
  }
  assert.equal(probeLane('gate', { env, hosted: true }).status, 2);
  assert.equal(probeLane('verify-parallel').status, 2);
});
