const TEST_OUTCOMES = new Set(['skipped', 'expected', 'unexpected', 'flaky']);
const RESULT_OUTCOMES = new Set(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']);

function fail(code) {
  throw new Error(code);
}

function validateConfiguredProjects(configured) {
  if (!Array.isArray(configured)) return;
  const names = configured.map(project => project?.name);
  if (names.some(name => typeof name !== 'string') || new Set(names).size !== names.length) {
    fail('PROJECT_DUPLICATE');
  }
}

// Playwright's own outcome rule (computeTestCaseOutcome, 1.63/1.64): interrupted attempts do not
// count, a skipped attempt of a test expected to run did not run, and any other mismatch fails.
function playwrightOutcome(attempts, expectedStatus) {
  let skipped = 0;
  let expected = 0;
  let unexpected = 0;
  for (const attempt of attempts) {
    if (attempt === 'interrupted' || (attempt === 'skipped' && expectedStatus !== 'skipped')) {
      continue;
    }
    if (attempt === 'skipped') skipped += 1;
    else if (attempt === expectedStatus) expected += 1;
    else unexpected += 1;
  }
  if (expected === 0 && unexpected === 0) return 'skipped';
  if (unexpected === 0) return 'expected';
  return expected === 0 && skipped === 0 ? 'unexpected' : 'flaky';
}

// R-04: a retry, a missing attempt or an outcome that its attempts do not explain is never clean.
function attemptFinding({ status, expectedStatus, results }) {
  const attempts = results.map(result => result.status);
  if (results.some((result, index) => result.retry !== index)) return 'attempt-missing';
  if (playwrightOutcome(attempts, expectedStatus) !== status) return 'attempt-unmatched';
  switch (status) {
    case 'flaky':
      return 'retry-recovered';
    case 'unexpected':
      return attempts.length > 1 ? 'retry-failed' : null;
    case 'skipped':
      if (expectedStatus !== 'skipped') return 'attempt-missing';
      return attempts.length > 1 ? 'attempt-retried' : null;
    default:
      return attempts.length > 1 ? 'attempt-retried' : null;
  }
}

function collectTest(currentTest, specFile, specRef, specProjects, state) {
  const project = currentTest?.projectName;
  if (typeof project !== 'string' || !state.safeName.test(project)) fail('PROJECT_INVALID');
  if (specProjects.has(project)) fail('PROJECT_DUPLICATE');
  specProjects.add(project);
  state.projects.add(project);
  if (!TEST_OUTCOMES.has(currentTest.status)) fail('OUTCOME_INVALID');
  if (!RESULT_OUTCOMES.has(currentTest.expectedStatus)) fail('OUTCOME_INVALID');
  if (!Array.isArray(currentTest.results)) fail('OUTCOME_INVALID');
  for (const result of currentTest.results) {
    if (!RESULT_OUTCOMES.has(result?.status)) fail('OUTCOME_INVALID');
  }
  if (currentTest.status === 'unexpected') state.failed = true;
  const finding = attemptFinding(currentTest);
  state.attempts.push({
    file: specFile,
    title: specRef.title,
    project,
    outcome: currentTest.status,
    attempts: currentTest.results.map(result => result.status),
    ...(finding && { finding }),
  });
  if (currentTest.results.length > 1 && currentTest.results.at(-1)?.status === 'passed') {
    state.retryRecovered.add(specFile);
  }
  state.total += 1;
}

function collectSpec(spec, parents, state) {
  if (!spec || typeof spec !== 'object' || typeof spec.id !== 'string' || !spec.id) {
    fail('SPEC_INVALID');
  }
  if (state.specIds.has(spec.id)) fail('SPEC_DUPLICATE');
  state.specIds.add(spec.id);
  const specFile = state.safeSpec(spec.file);
  state.specs.add(specFile);
  if (!Array.isArray(spec.tests) || spec.tests.length === 0) fail('SPEC_INVALID');
  const quarantined = spec.tags?.some(
    tag => typeof tag === 'string' && tag.replace(/^@/u, '') === 'quarantine'
  );
  if (quarantined) state.quarantined.add(specFile);
  const specRef = {
    title: [...parents, spec.title].filter(title => typeof title === 'string').join(' › '),
  };
  const specProjects = new Set();
  for (const currentTest of spec.tests) {
    collectTest(currentTest, specFile, specRef, specProjects, state);
  }
}

// The top-level suite is the file; nested suite titles belong to the test identity.
function collectSuite(suite, parents, state) {
  if (!suite || typeof suite !== 'object' || !Array.isArray(suite.specs)) {
    fail('SUITES_INVALID');
  }
  for (const spec of suite.specs) collectSpec(spec, parents, state);
  if (suite.suites !== undefined && !Array.isArray(suite.suites)) fail('SUITES_INVALID');
  for (const nested of suite.suites ?? []) {
    const title = typeof nested?.title === 'string' ? [nested.title] : [];
    collectSuite(nested, [...parents, ...title], state);
  }
}

export function collectReportEvidence(parsed, { safeName, safeSpec }) {
  if (!Array.isArray(parsed?.suites) || parsed.suites.length === 0) fail('SUITES_INVALID');
  validateConfiguredProjects(parsed?.config?.projects);
  const state = {
    safeName,
    safeSpec,
    projects: new Set(),
    specs: new Set(),
    specIds: new Set(),
    retryRecovered: new Set(),
    attempts: [],
    quarantined: new Set(),
    total: 0,
    failed: Array.isArray(parsed.errors) && parsed.errors.length > 0,
  };
  for (const suite of parsed.suites) collectSuite(suite, [], state);
  if (state.total === 0) fail('REPORT_EMPTY');
  return state;
}
