import { createHash } from 'node:crypto';
import path from 'node:path';
import { collectReportEvidence } from './playwright-lane-evidence-collector.mjs';

const SAFE_NAME = /^[a-z0-9-]+$/u;

function fail(code) {
  throw new Error(code);
}

export function playwrightReportArgs(evidenceLane) {
  const args = ['--trace=retain-on-failure'];
  if (typeof evidenceLane !== 'string' || !SAFE_NAME.test(evidenceLane)) {
    args.push('--reporter=line');
  }
  return args;
}

function rawReport(report) {
  if (Buffer.isBuffer(report)) return report;
  if (report instanceof Uint8Array) return Buffer.from(report);
  if (typeof report === 'string') return Buffer.from(report);
  if (report && typeof report === 'object') return Buffer.from(JSON.stringify(report));
  return fail('REPORT_INVALID');
}

function safeSpec(file) {
  if (typeof file !== 'string' || !file || file.includes('\\') || path.posix.isAbsolute(file)) {
    return fail('SPEC_PATH_INVALID');
  }
  const segments = file.split('/');
  if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
    return fail('SPEC_PATH_INVALID');
  }
  const normalized = file.startsWith('e2e/') ? file : `e2e/${file}`;
  if (!/\.[cm]?[jt]sx?$/u.test(normalized)) return fail('SPEC_PATH_INVALID');
  return normalized;
}

const compareText = (left, right) => left.localeCompare(right);
const compareAttempt = (left, right) =>
  compareText(left.file, right.file) ||
  compareText(left.title, right.title) ||
  compareText(left.project, right.project);

// Every attempt stays in the summary. Hosted-only R-04 evidence requires attemptGate.clean; any
// failure, retry, missing or unmatched attempt requires a fresh full M4 gate instead.
function attemptEvidence(evidence) {
  const attempts = [...evidence.attempts].sort(compareAttempt);
  const findings = attempts.filter(record => record.finding);
  const pick = finding =>
    findings
      .filter(record => record.finding === finding)
      .map(({ file, title, project, attempts: outcomes }) => ({
        file,
        title,
        project,
        attempts: outcomes,
      }));
  const reasons = [...new Set(findings.map(record => record.finding))].sort(compareText);
  if (evidence.failed) reasons.unshift('status-fail');
  return {
    attempts,
    flaky: pick('retry-recovered'),
    retryFailed: pick('retry-failed'),
    attemptAnomalies: findings
      .filter(record => record.finding.startsWith('attempt-'))
      .map(({ file, title, project, attempts: outcomes, finding }) => ({
        file,
        title,
        project,
        attempts: outcomes,
        reason: finding,
      })),
    attemptGate: { clean: reasons.length === 0, fullM4Required: reasons.length > 0, reasons },
  };
}

function parseReport(bytes) {
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    return fail('REPORT_JSON_INVALID');
  }
}

// The hosted setup run writes its own report before the gate replaces report.json. Its retries
// and anomalies count for the lane: an unreadable setup report is never clean either.
export function setupReportEvidence(report) {
  try {
    const bytes = rawReport(report);
    const evidence = collectReportEvidence(parseReport(bytes), { safeName: SAFE_NAME, safeSpec });
    return {
      status: evidence.failed ? 'fail' : 'pass',
      ...attemptEvidence(evidence),
      reportSha256: createHash('sha256').update(bytes).digest('hex'),
    };
  } catch {
    const reasons = ['report-invalid'];
    return { status: 'fail', attemptGate: { clean: false, fullM4Required: true, reasons } };
  }
}

function withSetup(summary, setup) {
  if (!setup) return summary;
  const reasons = [
    ...summary.attemptGate.reasons,
    ...setup.attemptGate.reasons.map(reason => `setup-${reason}`),
  ];
  const attemptGate = { clean: reasons.length === 0, fullM4Required: reasons.length > 0, reasons };
  return { ...summary, attemptGate, setup };
}

export function summarizePlaywrightReport({ report, headSha, lane, setupReport }) {
  if (typeof headSha !== 'string' || !/^[0-9a-f]{40}$/iu.test(headSha)) {
    fail('HEAD_SHA_INVALID');
  }
  if (typeof lane !== 'string' || !SAFE_NAME.test(lane)) fail('LANE_INVALID');
  const bytes = rawReport(report);
  const evidence = collectReportEvidence(parseReport(bytes), { safeName: SAFE_NAME, safeSpec });
  const summary = {
    schemaVersion: 2,
    headSha: headSha.toLowerCase(),
    lane,
    status: evidence.failed ? 'fail' : 'pass',
    projects: [...evidence.projects].sort(compareText),
    specs: [...evidence.specs].sort(compareText),
    total: evidence.total,
    retryRecovered: [...evidence.retryRecovered].sort(compareText),
    quarantined: [...evidence.quarantined].sort(compareText),
    ...attemptEvidence(evidence),
    reportSha256: createHash('sha256').update(bytes).digest('hex'),
  };
  return withSetup(
    summary,
    setupReport === undefined ? undefined : setupReportEvidence(setupReport)
  );
}
