import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkReportFixture, probeLane } from './e2e-lane-runner-test-fixture.mjs';
import { makeReport } from './playwright-lane-evidence-fixtures.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const script = fileURLToPath(new URL('./mk-gate-skip-report.mjs', import.meta.url));

test('MK baseline writer refuses CI before opening the report', t => {
  const directory = mkdtempSync(path.join(tmpdir(), 'mk-baseline-ci-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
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

test('MK baseline writer only reads regular JSON reports inside the repository', t => {
  // Below the ignored tmp/: an untracked folder beside the sources makes the checkout look changed to
  // the QA server contracts, which run at the same time in another shard.
  const scratch = path.join(repoRoot, 'tmp');
  mkdirSync(scratch, { recursive: true });
  const inside = mkdtempSync(path.join(scratch, 'mk-baseline-test-'));
  t.after(() => rmSync(inside, { recursive: true, force: true }));
  const outside = mkdtempSync(path.join(tmpdir(), 'mk-baseline-test-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  const invalidReport = '{"errors":[],"suites":[]}';
  const outsideReport = path.join(outside, 'report.json');
  const insideReport = path.join(inside, 'report.json');
  const wrongExtension = path.join(inside, 'report.txt');
  const directory = path.join(inside, 'directory.json');
  const symlink = path.join(inside, 'linked.json');
  for (const file of [outsideReport, insideReport, wrongExtension]) {
    writeFileSync(file, invalidReport);
  }
  mkdirSync(directory);
  symlinkSync(outsideReport, symlink);

  for (const [report, expected] of [
    [path.relative(repoRoot, insideReport), /Empty MK gate report/u],
    [
      path.relative(repoRoot, outsideReport),
      /Report must be a regular .json file inside the repository/u,
    ],
    [wrongExtension, /Report must be a regular .json file inside the repository/u],
    [directory, /Report must be a regular .json file inside the repository/u],
    [symlink, /Report must be a regular .json file inside the repository/u],
  ]) {
    const result = spawnSync(process.execPath, [script, '--write-baseline', report], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {},
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1, report);
    assert.match(result.stderr, expected);
  }
});

test('hosted MK lane names a retry-recovered test as not clean for R-04 without failing', () => {
  const retryWarning = /Warning: Hosted MK gate test passed only after retry/u;
  const clean = probeLane('pr-mk-contract', {
    hosted: true,
    mkReport: JSON.stringify(mkReportFixture),
  });
  assert.ifError(clean.error);
  assert.equal(clean.status, 0, clean.stderr);
  assert.doesNotMatch(clean.stderr, retryWarning);
  assert.doesNotMatch(clean.stdout, /R04-FULL-M4-REQUIRED/u);

  const report = structuredClone(mkReportFixture);
  const legal = report.suites.find(suite => suite.title === 'gate/member-legal-acceptance.spec.ts');
  Object.assign(legal.specs[0].tests[0], {
    status: 'flaky',
    results: [{ status: 'failed' }, { status: 'passed' }],
  });
  const flaky = probeLane('pr-mk-contract', { hosted: true, mkReport: JSON.stringify(report) });
  assert.ifError(flaky.error);
  assert.equal(flaky.status, 0, flaky.stderr);
  assert.match(flaky.stdout, /^R04-FULL-M4-REQUIRED retry-recovered$/mu);
  assert.match(
    flaky.stderr,
    /Warning: Hosted MK gate test passed only after retry \(attempts: failed, passed\); R-04 requires a full M4 gate: gate\/member-legal-acceptance\.spec\.ts › /u
  );
});

test('hosted KS and MK lanes keep setup retries out of a clean R-04 result', () => {
  const cleanSetup = makeReport();
  const retriedSetup = makeReport();
  Object.assign(retriedSetup.suites[0].specs[0].tests[0], {
    status: 'flaky',
    results: [
      { retry: 0, status: 'failed' },
      { retry: 1, status: 'passed' },
    ],
  });
  for (const lane of ['pr-ks', 'pr-mk-contract']) {
    for (const [setup, expected] of [
      [cleanSetup, null],
      [retriedSetup, 'R04-FULL-M4-REQUIRED setup-retry-recovered'],
    ]) {
      const result = probeLane(lane, {
        hosted: true,
        env: { PW_EVIDENCE_LANE: 'pr-gate' },
        setupReport: JSON.stringify(setup),
      });
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      const lines = result.stdout.split('\n').filter(line => line.startsWith('R04-'));
      assert.deepEqual(lines, expected ? [expected] : [], lane);
    }
  }
});
