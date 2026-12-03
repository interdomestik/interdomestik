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

function readProofReport(report, head, mode) {
  try {
    return {
      summary: summarizePlaywrightReport({ report, headSha: head, lane: mode }),
      parsed: JSON.parse(report.toString('utf8')),
    };
  } catch {
    reportRefused();
  }
}

function isAllowedSkip(item, file, project, mode) {
  if (mode !== 'open-regression' || item.status !== 'skipped' || item.expectedStatus !== 'skipped')
    return false;
  if (file === DRAFT || (file === S5 && project === KS)) reportRefused();
  return true;
}

function observeTest(item, specId, file, evidence, context) {
  const { projects, mode, reportSha256 } = context;
  const { ids, counts, files, drafts } = evidence;
  const project = item.projectName;
  const id = `${project}:${specId}`;
  if (!projects.includes(project) || ids.has(id)) reportRefused();
  ids.add(id);

  if (isAllowedSkip(item, file, project, mode)) {
    counts.skipped += 1;
    return;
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
    if (evidence.s5Owner || project !== KS) reportRefused();
    evidence.s5Owner = { project: KS, file, testId: specId, reportSha256, passed: true };
  }
}

function collectEvidence(parsed, total, context) {
  const evidence = {
    counts: { total, passed: 0, failed: 0, skipped: 0, cancelled: 0 },
    files: new Map(),
    drafts: new Map(),
    ids: new Set(),
    s5Owner: undefined,
  };
  for (const spec of reportSpecs(parsed.suites)) {
    const file = spec.file.startsWith('e2e/')
      ? `apps/web/${spec.file}`
      : `apps/web/e2e/${spec.file}`;
    for (const item of spec.tests) observeTest(item, spec.id, file, evidence, context);
  }
  return evidence;
}

function assertProofSelection(mode, projects, { files, drafts, s5Owner }) {
  if (mode === 'open-regression') {
    if (projects.includes(KS) !== Boolean(s5Owner) || projects.some(p => drafts.get(p) !== 11))
      reportRefused();
  } else if (mode === 'closed') {
    if (
      files.size !== 3 ||
      !files.has(CLOSED) ||
      files.get(DRAFT) !== 11 ||
      files.get(PRICING) !== 4
    )
      reportRefused();
  } else if (mode !== 'absent' || files.size !== 1 || !files.has(CLOSED)) {
    reportRefused();
  }
}

export function observeCodeLoginProofReport(report, { head, mode, projects = [KS] }) {
  const { summary, parsed } = readProofReport(report, head, mode);
  if (summary.status !== 'pass' || summary.retryRecovered.length) reportRefused();
  const { reportSha256 } = summary;
  const evidence = collectEvidence(parsed, summary.total, { mode, projects, reportSha256 });
  const { counts, s5Owner } = evidence;
  if (!counts.passed || counts.passed + counts.skipped !== counts.total) reportRefused();
  assertProofSelection(mode, projects, evidence);

  return {
    mode,
    reportSha256,
    selectedFiles: summary.specs.map(file => `apps/web/${file}`),
    counts,
    ...(s5Owner && { s5Owner }),
  };
}
