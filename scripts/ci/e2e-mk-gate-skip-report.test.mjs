import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { structuredArtifactOwner } from '../modularity-guard-policy.mjs';
import { head, mkReportFixture, probeLane } from './e2e-lane-runner-test-fixture.mjs';
import { assertMkGateSkips } from './mk-gate-skip-report.mjs';

const legalFile = 'gate/member-legal-acceptance.spec.ts';
const skippedFile = 'gate/acq2b2-activation-invite.spec.ts';
const fileSuite = (report, file) => report.suites.find(suite => suite.title === file);

const playwrightCommand = ['--filter', '@interdomestik/web', 'exec', 'playwright', 'test'];
const smokeCommand = ['--filter', '@interdomestik/web', 'run', 'e2e:smoke'];
const repoRoot = fileURLToPath(new URL('../../', import.meta.url));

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

test('hosted MK gate rejects a new skip even when it runs an M4 baseline skip', () => {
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
  assert.match(result.stderr, /MK gate has unexpected hosted skips outside the M4 baseline/u);
  assert.doesNotMatch(result.stderr, /MK gate tests differ/u);
  assert.match(result.stderr, /\+ .*a new member records both attestations/u);
  assert.doesNotMatch(result.stderr, /an approved cash member sets a password/u);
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
  assert.doesNotMatch(result.stderr, /unexpected hosted skips/u);
  assert.match(
    result.stderr,
    /- .*member-legal-acceptance\.spec\.ts › a new member records both attestations/u
  );
  assert.match(result.stderr, /--write-baseline <report\.json>/u);
});

test('hosted MK gate reports M4 baseline skips that passed or passed on retry', () => {
  for (const [status, attempts] of [
    ['expected', ['passed']],
    ['flaky', ['failed', 'passed']],
  ]) {
    const report = structuredClone(mkReportFixture);
    const [recovery] = fileSuite(report, 'gate/different-email-recovery.spec.ts').suites[0].specs;
    assert.equal(recovery.tests[0].status, 'skipped');
    recovery.tests[0] = {
      projectName: 'gate-mk-mk',
      status,
      expectedStatus: 'passed',
      results: attempts.map(attempt => ({ status: attempt })),
    };
    const result = probeLane('pr-mk-contract', { hosted: true, mkReport: JSON.stringify(report) });
    assert.equal(result.invocations.length, 2);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stdout,
      /Info: Hosted MK gate ran an M4 baseline skip: .*different-email-recovery\.spec\.ts › .* › completes both proofs while intake is open/u
    );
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

test('the MK gate skip baseline has an exact structured artifact owner', () => {
  assert.equal(
    structuredArtifactOwner('scripts/ci/fixtures/mk-gate-expected-skips.json'),
    'scripts/ci/mk-gate-skip-report.mjs'
  );
  assert.equal(structuredArtifactOwner('scripts/ci/fixtures/other.json'), null);
});
