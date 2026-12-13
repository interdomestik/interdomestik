import assert from 'node:assert/strict';
import baseline from './fixtures/mk-gate-expected-skips.json' with { type: 'json' };

const separator = ' › ';
const key = (file, title) => `${file}${separator}${title}`;
const expected = new Set(
  Object.entries(baseline.skipped).flatMap(([file, titles]) =>
    titles.map(title => key(file, title))
  )
);

export function assertMkGateSkips(report) {
  assert.ok(Array.isArray(report?.suites), 'Missing MK gate report suites');
  assert.ok(
    Array.isArray(report.errors) && report.errors.length === 0,
    'Invalid MK gate report errors'
  );
  const skipped = new Set();
  let total = 0;

  function collect(suite, parents) {
    assert.ok(Array.isArray(suite?.specs), 'Invalid MK gate report suite');
    for (const spec of suite.specs) {
      assert.ok(
        typeof spec?.file === 'string' &&
          spec.file &&
          typeof spec.title === 'string' &&
          spec.title &&
          Array.isArray(spec.tests) &&
          spec.tests.length === 1,
        'Invalid MK gate report spec'
      );
      const [result] = spec.tests;
      assert.equal(result?.projectName, 'gate-mk-mk', 'Wrong project in MK gate report');
      assert.ok(
        ['expected', 'flaky', 'skipped'].includes(result.status) &&
          ['passed', 'failed', 'skipped'].includes(result.expectedStatus) &&
          Array.isArray(result.results) &&
          result.results.length > 0 &&
          result.results.every(attempt =>
            ['passed', 'failed', 'timedOut', 'skipped'].includes(attempt?.status)
          ),
        'Incomplete MK gate test result'
      );
      total += 1;
      if (result.status === 'skipped' || result.expectedStatus === 'skipped') {
        const id = key(spec.file, [...parents, spec.title].join(separator));
        assert.ok(!skipped.has(id), `Duplicate MK gate skip: ${id}`);
        skipped.add(id);
      }
    }
    assert.ok(
      suite.suites === undefined || Array.isArray(suite.suites),
      'Invalid MK gate nested suites'
    );
    for (const nested of suite.suites ?? []) {
      assert.ok(typeof nested?.title === 'string', 'Missing MK gate suite title');
      collect(nested, [...parents, nested.title]);
    }
  }

  // The top-level suite is the file. Nested suite titles belong to the test identity.
  for (const suite of report.suites) collect(suite, []);
  assert.ok(total > 0, 'Empty MK gate report');
  const unexpected = [...skipped].filter(id => !expected.has(id));
  const missing = [...expected].filter(id => !skipped.has(id));
  if (unexpected.length || missing.length) {
    throw new Error(
      [
        'MK gate skips differ from the M4 baseline',
        ...unexpected.map(id => `+ ${id}`),
        ...missing.map(id => `- ${id}`),
      ].join('\n')
    );
  }
}
