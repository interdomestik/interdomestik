import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { encode, HEAD, makeReport, SPEC } from './playwright-lane-evidence-fixtures.mjs';

const repoRoot = fileURLToPath(new URL('../../', import.meta.url));
const script = fileURLToPath(new URL('./playwright-lane-evidence.mjs', import.meta.url));
const evidenceRoot = path.join(repoRoot, 'tmp/verification-evidence');

// Runs the real CLI entry point on fixture reports (bytes, or null for none).
function spawnEntryPoint(t, report, setupReport = null) {
  // Below the ignored tmp/, so that no other shard sees a changed checkout.
  const scratch = path.join(repoRoot, 'tmp');
  mkdirSync(scratch, { recursive: true });
  const reportDir = mkdtempSync(path.join(scratch, 'lane-evidence-attempts-'));
  t.after(() => rmSync(reportDir, { recursive: true, force: true }));
  if (report !== null) writeFileSync(path.join(reportDir, 'report.json'), report);
  if (setupReport !== null) writeFileSync(path.join(reportDir, 'setup-report.json'), setupReport);
  const name = `attempts-test-${path.basename(reportDir).slice(-8)}.json`;
  const outputPath = path.join(evidenceRoot, name);
  t.after(() => rmSync(outputPath, { force: true }));
  const result = spawnSync(
    process.execPath,
    [
      script,
      `--report=${path.relative(repoRoot, path.join(reportDir, 'report.json'))}`,
      `--head=${HEAD}`,
      '--lane=pr-gate',
      `--out=tmp/verification-evidence/${name}`,
    ],
    { cwd: repoRoot, encoding: 'utf8', env: {} }
  );
  assert.ifError(result.error);
  return { result, outputPath };
}

function runEntryPoint(t, report, setupReport = null) {
  const { result, outputPath } = spawnEntryPoint(t, encode(report), setupReport);
  assert.equal(result.status, 0, result.stderr);
  const summary = JSON.parse(readFileSync(outputPath, 'utf8'));
  const { clean, reasons } = summary.attemptGate;
  assert.equal(result.stdout, clean ? '' : `R04-FULL-M4-REQUIRED ${reasons.join(',')}\n`);
  return summary;
}

function firstTest(report) {
  return report.suites[0].specs[0].tests[0];
}

function attempts(...statuses) {
  return statuses.map((status, retry) => ({ retry, status }));
}

const identity = { file: SPEC, title: 'header fits', project: 'gate-ks-sq' };

test('a clean run keeps every attempt and stays clean for R-04', t => {
  const summary = runEntryPoint(t, makeReport());
  assert.equal(summary.status, 'pass');
  assert.equal(summary.attempts.length, summary.total);
  assert.ok(summary.attempts.every(record => record.attempts.join() === 'passed'));
  assert.deepEqual(summary.flaky, []);
  assert.deepEqual(summary.attemptGate, { clean: true, fullM4Required: false, reasons: [] });
});

test('a test that passed only after a retry is flaky and requires full M4', t => {
  const report = makeReport();
  Object.assign(firstTest(report), { status: 'flaky', results: attempts('failed', 'passed') });
  const summary = runEntryPoint(t, report);
  assert.equal(summary.status, 'pass');
  assert.deepEqual(summary.retryRecovered, [SPEC]);
  assert.deepEqual(summary.flaky, [{ ...identity, attempts: ['failed', 'passed'] }]);
  assert.deepEqual(summary.attemptGate, {
    clean: false,
    fullM4Required: true,
    reasons: ['retry-recovered'],
  });
  const record = summary.attempts.find(item => item.project === 'gate-ks-sq');
  assert.deepEqual(record, {
    ...identity,
    outcome: 'flaky',
    attempts: ['failed', 'passed'],
    finding: 'retry-recovered',
  });
});

test('a retry that still failed is recorded with every attempt', t => {
  const report = makeReport();
  Object.assign(firstTest(report), {
    status: 'unexpected',
    results: attempts('failed', 'timedOut'),
  });
  const summary = runEntryPoint(t, report);
  assert.equal(summary.status, 'fail');
  assert.deepEqual(summary.flaky, []);
  assert.deepEqual(summary.retryFailed, [{ ...identity, attempts: ['failed', 'timedOut'] }]);
  assert.deepEqual(summary.attemptGate.reasons, ['status-fail', 'retry-failed']);
  assert.equal(summary.attemptGate.fullM4Required, true);
});

test('missing or unmatched attempts are never clean, even with a pass status', t => {
  const cases = [
    [
      'retry gap',
      { status: 'flaky', results: [attempts('failed')[0], { retry: 2, status: 'passed' }] },
      'attempt-missing',
    ],
    ['no retry index', { results: [{ status: 'passed' }] }, 'attempt-missing'],
    ['not run', { status: 'skipped', results: [] }, 'attempt-missing'],
    ['expected after failure', { results: attempts('failed', 'passed') }, 'attempt-unmatched'],
    [
      'flaky without failure',
      { status: 'flaky', results: attempts('passed', 'passed') },
      'attempt-unmatched',
    ],
    ['skipped that ran', { status: 'skipped', results: attempts('passed') }, 'attempt-unmatched'],
  ];
  for (const [label, mutation, reason] of cases) {
    const report = makeReport();
    Object.assign(firstTest(report), mutation);
    const summary = runEntryPoint(t, report);
    assert.equal(summary.status, 'pass', label);
    assert.deepEqual(
      summary.attemptAnomalies,
      [{ ...identity, attempts: mutation.results.map(item => item.status), reason }],
      label
    );
    assert.deepEqual(
      summary.attemptGate,
      { clean: false, fullM4Required: true, reasons: [reason] },
      label
    );
  }
});

test('Playwright-flaky serial retries after a skipped attempt are retry-recovered', t => {
  const report = makeReport();
  const results = attempts('skipped', 'failed', 'passed');
  Object.assign(firstTest(report), { status: 'flaky', results });
  const summary = runEntryPoint(t, report);
  assert.deepEqual(summary.flaky, [{ ...identity, attempts: ['skipped', 'failed', 'passed'] }]);
  assert.deepEqual(summary.attemptAnomalies, []);
  assert.deepEqual(summary.attemptGate.reasons, ['retry-recovered']);
});

test('a skipped attempt of a test expected to run, or a retried skip, is never clean', t => {
  const cases = [
    ['expected pass, skipped', 'passed', attempts('skipped'), 'attempt-missing'],
    ['expected skip, retried', 'skipped', attempts('skipped', 'skipped'), 'attempt-retried'],
    ['did not run, then passed', 'passed', attempts('skipped', 'passed'), 'attempt-retried'],
  ];
  for (const [label, expectedStatus, results, reason] of cases) {
    const report = makeReport();
    const status = results.at(-1).status === 'passed' ? 'expected' : 'skipped';
    Object.assign(firstTest(report), { status, expectedStatus, results });
    const summary = runEntryPoint(t, report);
    assert.equal(summary.status, 'pass', label);
    assert.deepEqual(
      summary.attemptAnomalies,
      [{ ...identity, attempts: results.map(item => item.status), reason }],
      label
    );
    assert.deepEqual(
      summary.attemptGate,
      { clean: false, fullM4Required: true, reasons: [reason] },
      label
    );
  }
});

test('a setup retry or unreadable setup report makes the lane not clean', t => {
  const setup = makeReport();
  Object.assign(firstTest(setup), { status: 'flaky', results: attempts('failed', 'passed') });
  const retried = runEntryPoint(t, makeReport(), encode(setup));
  assert.deepEqual(retried.flaky, []);
  assert.deepEqual(retried.setup.flaky, [{ ...identity, attempts: ['failed', 'passed'] }]);
  assert.deepEqual(retried.attemptGate.reasons, ['setup-retry-recovered']);
  const invalid = runEntryPoint(t, makeReport(), '{');
  assert.deepEqual(invalid.attemptGate.reasons, ['setup-report-invalid']);
  const clean = runEntryPoint(t, makeReport(), encode());
  assert.deepEqual(clean.attemptGate, { clean: true, fullM4Required: false, reasons: [] });
  assert.equal(clean.setup.status, 'pass');
});

test('a missing or unparseable report prints the R-04 line and exits 1', t => {
  for (const [report, reason, code] of [
    [null, 'report-missing', 'REPORT_MISSING'],
    ['{', 'report-invalid', 'REPORT_JSON_INVALID'],
  ]) {
    const { result } = spawnEntryPoint(t, report);
    assert.equal(result.status, 1, code);
    assert.equal(result.stdout, `R04-FULL-M4-REQUIRED ${reason}\n`);
    assert.equal(result.stderr, `${code}\n`);
  }
});
