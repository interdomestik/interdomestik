import { summarizePlaywrightReport } from './playwright-lane-evidence-policy.mjs';

const KS = 'gate-ks-sq';
const S5 = 'apps/web/e2e/gate/s5-new-account-otp-secure-save.spec.ts';
const CLOSED = 'apps/web/e2e/code-login-closed.proof.ts';
const DRAFT = 'apps/web/e2e/gate/account-draft-continuity.spec.ts';
const PRICING = 'apps/web/e2e/pricing-otp-security.spec.ts';

function reportRefused() {
  throw new Error('CODE_LOGIN_REPORT_REFUSED');
}

function* reportSpecs(suites) {
  for (const suite of suites) {
    yield* suite.specs;
    yield* reportSpecs(suite.suites ?? []);
  }
}

export function observeCodeLoginProofReport(report, { head, mode, projects = [KS] }) {
  let summary;
  let parsed;
  try {
    summary = summarizePlaywrightReport({ report, headSha: head, lane: mode });
    parsed = JSON.parse(report.toString('utf8'));
  } catch {
    reportRefused();
  }
  if (summary.status !== 'pass' || summary.retryRecovered.length) reportRefused();

  const counts = { total: summary.total, passed: 0, failed: 0, skipped: 0, cancelled: 0 };
  const files = new Map();
  const drafts = new Map();
  const ids = new Set();
  let s5Owner;
  for (const spec of reportSpecs(parsed.suites)) {
    const file = spec.file.startsWith('e2e/')
      ? `apps/web/${spec.file}`
      : `apps/web/e2e/${spec.file}`;
    for (const item of spec.tests) {
      const project = item.projectName;
      const id = `${project}:${spec.id}`;
      if (!projects.includes(project) || ids.has(id)) reportRefused();
      ids.add(id);
      if (
        item.status === 'skipped' &&
        item.expectedStatus === 'skipped' &&
        mode === 'open-regression'
      ) {
        if (file === DRAFT || (file === S5 && project === KS)) reportRefused();
        counts.skipped += 1;
        continue;
      }
      if (
        item.status !== 'expected' ||
        item.expectedStatus !== 'passed' ||
        item.results.length !== 1 ||
        item.results[0].status !== 'passed'
      )
        reportRefused();
      counts.passed += 1;
      files.set(file, (files.get(file) ?? 0) + 1);
      if (file === DRAFT) drafts.set(project, (drafts.get(project) ?? 0) + 1);
      if (file === S5) {
        if (s5Owner || project !== KS) reportRefused();
        s5Owner = {
          project: KS,
          file,
          testId: spec.id,
          reportSha256: summary.reportSha256,
          passed: true,
        };
      }
    }
  }
  if (!counts.passed || counts.passed + counts.skipped !== counts.total) reportRefused();
  if (mode === 'open-regression') {
    if (projects.includes(KS) !== Boolean(s5Owner) || projects.some(p => drafts.get(p) !== 11))
      reportRefused();
  } else if (mode === 'closed') {
    if (
      files.size !== 3 ||
      !files.has(CLOSED) ||
      files.get(DRAFT) !== 11 ||
      files.get(PRICING) !== 4
    ) {
      reportRefused();
    }
  } else if (mode !== 'absent' || files.size !== 1 || !files.has(CLOSED)) {
    reportRefused();
  }

  return {
    mode,
    reportSha256: summary.reportSha256,
    selectedFiles: summary.specs.map(file => `apps/web/${file}`),
    counts,
    ...(s5Owner && { s5Owner }),
  };
}
