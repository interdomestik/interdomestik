import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { projectCoverageTargets } from '../db-lanes/coverage-lane.mjs';
import { repoRoot } from './membership.mjs';
import { listBrowserSpecs, runnableSpecs, SET_ASIDE } from './runner-lists.mjs';

/** A small project of its own that uses the real runner of a workspace package. */
function projectOf(t, owner, files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'test-lanes-lists-')));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const [file, source] of Object.entries(files)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), source);
  }
  const [project] = Object.keys(files)[0].split('/package.json');
  symlinkSync(join(repoRoot, owner, 'node_modules'), join(root, project, 'node_modules'));
  return root;
}

test('Playwright itself names the specs of a tag, and only those with a case that runs', t => {
  const spec = body => `import { test } from '@playwright/test';\n${body}\n`;
  const root = projectOf(t, 'apps/web', {
    'web/package.json': '{ "name": "web", "private": true }',
    'web/playwright.config.ts':
      "export default { testDir: './e2e', projects: [{ name: 'one', testIgnore: /visual/ }] };",
    'web/e2e/smoke.spec.ts': spec("test('@smoke opens', () => {});"),
    'web/e2e/comment.spec.ts': spec("// Not part of @smoke\ntest('opens', () => {});"),
    'web/e2e/skipped.spec.ts': spec("test.skip('@smoke one', () => {});"),
    'web/e2e/fixme.spec.ts': spec("test.fixme('@smoke one', () => {});"),
    'web/e2e/block.spec.ts': spec(
      "test.describe.skip('x', () => { test('@smoke one', () => {}); });"
    ),
    'web/e2e/setting.spec.ts': spec(
      "test.describe('x', () => { test.skip(!process.env.TEST_LANES_OPT_IN, 'x'); test('@smoke one', () => {}); });"
    ),
    'web/e2e/aside.spec.ts': spec("test('@quarantine one', () => {});"),
    'web/e2e/visual/picture.spec.ts': spec("test('@smoke one', () => {});"),
  });
  process.env.TEST_LANES_OPT_IN = '1';
  t.after(() => delete process.env.TEST_LANES_OPT_IN);
  const listed = (...args) =>
    [...listBrowserSpecs(root, args, {}, 'web')].sort((a, b) => a.localeCompare(b));
  assert.deepEqual(listed('--grep', '@smoke'), ['web/e2e/smoke.spec.ts']);
  assert.deepEqual(listed(`--grep-invert=${SET_ASIDE}`), [
    'web/e2e/comment.spec.ts',
    'web/e2e/smoke.spec.ts',
  ]);
  assert.throws(() => listed('--grep', '@nothing'));
  assert.throws(() => listed('--project=unknown'));
});

test('a report with an error proves nothing', () => {
  const report = { config: { rootDir: '/x' }, suites: [], errors: [{ message: 'broken spec' }] };
  assert.throws(() => runnableSpecs(report, '/x'), /broken spec/u);
});

test('Vitest itself names the source tests: a file outside the include gets no credit', t => {
  const body = "import { it } from 'vitest';\nit('runs', () => {});\n";
  const manifest = { name: '@interdomestik/domain-x', scripts: { 'test:unit': 'vitest run' } };
  const project = 'packages/domain-x';
  const root = projectOf(t, 'packages/domain-claims', {
    [`${project}/package.json`]: JSON.stringify(manifest),
    [`${project}/vitest.config.mjs`]: "export default { test: { include: ['src/**/*.test.ts'] } };",
    [`${project}/src/demo.test.ts`]: body,
    [`${project}/src/demo.test.tsx`]: body,
  });
  const candidates = ['demo.test.ts', 'demo.test.tsx'].map(name => `${project}/src/${name}`);
  const covered = (change, filter = '@interdomestik/domain-*') => [
    ...projectCoverageTargets(root, project, candidates, { ...manifest, ...change }, [
      { filter, runner: 'test:unit', vitestOptions: [] },
    ]),
  ];
  assert.deepEqual(covered({}), [`${project}/src/demo.test.ts`]);
  assert.deepEqual(covered({ scripts: { 'test:unit': 'echo none' } }), []);
  assert.deepEqual(covered({}, '@interdomestik/shared-auth'), []);
});
