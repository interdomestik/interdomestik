import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { repoRoot } from './membership.mjs';
import { coverageFiles, listBrowserSpecs, runnableSpecs, SET_ASIDE } from './runner-lists.mjs';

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

const PROJECT = 'packages/domain-x';
/** The files of a small package that the coverage gate runs, with one part of it changed. */
function covered(t, { config = "include: ['src/**/*.test.ts']", files = {}, ...change } = {}) {
  const manifest = { name: '@interdomestik/domain-x', scripts: { 'test:unit': 'vitest run' } };
  const own = Object.fromEntries(
    Object.entries({ 'demo.test.ts': "it('runs', () => {});", ...files }).map(([name, body]) => [
      `${PROJECT}/src/${name}`,
      `import { describe, it } from 'vitest';\n${body}\n`,
    ])
  );
  const root = projectOf(t, 'packages/domain-claims', {
    [`${PROJECT}/package.json`]: JSON.stringify({ ...manifest, ...change.manifest }),
    [`${PROJECT}/vitest.config.mjs`]: change.source ?? `export default { test: { ${config} } };`,
    ...own,
  });
  const invocation = { filter: '@interdomestik/domain-*', runner: 'test:unit', vitestOptions: [] };
  const read = file => readFileSync(join(root, file), 'utf8');
  return [
    ...coverageFiles(root, Object.keys(own), read, [{ ...invocation, ...change.invocation }]),
  ].map(file => file.slice(`${PROJECT}/src/`.length));
}

test('Vitest itself names the source tests: a file outside the include gets no credit', t => {
  assert.deepEqual(covered(t, { files: { 'demo.test.tsx': "it('x', () => {});" } }), [
    'demo.test.ts',
  ]);
  assert.deepEqual(covered(t, { manifest: { scripts: { 'test:unit': 'echo none' } } }), []);
  assert.deepEqual(covered(t, { invocation: { filter: '@interdomestik/shared-auth' } }), []);
});

test('a file counts only when Vitest selects a case of it with the settings of the lane', t => {
  process.env.TEST_LANES_OPT_IN = '1';
  t.after(() => delete process.env.TEST_LANES_OPT_IN);
  const files = {
    'skipped.test.ts': "it.skip('x', () => {});",
    'todo.test.ts': "it.todo('x');",
    'block.test.ts': "describe.skip('x', () => { it('y', () => {}); });",
    'option.test.ts': "it('x', { skip: true }, () => {});",
    'waits.test.ts':
      "describe.runIf(process.env.TEST_LANES_OPT_IN)('x', () => { it('y', () => {}); });",
    'alias.test.ts':
      "const suite = process.env.TEST_LANES_OPT_IN ? describe : describe.skip;\nsuite('x', () => { it('y', () => {}); });",
    // These are selected, although a parser alone cannot tell or would say no.
    'ci.test.ts': "it.runIf(process.env.CI)('x', () => {});",
    'helper.test.ts': "const add = name => it(name, () => {});\n['a', 'b'].forEach(add);",
    'mixed.test.ts': "it.skip('x', () => {});\nit('y', () => {});",
  };
  assert.deepEqual(
    covered(t, { files }).sort((a, b) => a.localeCompare(b)),
    ['ci.test.ts', 'demo.test.ts', 'helper.test.ts', 'mixed.test.ts']
  );
});

test('a Vitest setting that can leave out cases is refused with its name', t => {
  const include = "include: ['src/**/*.test.ts']";
  for (const [name, setting] of [
    ['testNamePattern', 'testNamePattern: /^other/'],
    ['testNamePattern', "testNamePattern: 'runs'"],
    ['shard', "shard: '1/2'"],
    ['bail', 'bail: 1'],
    ['testNamePattern', 'testNamePattern: process.env.GITHUB_ACTIONS && /^other/'],
    ['projects', "projects: [{ test: { name: 'a', testNamePattern: /^other/ } }]"],
    ['retry', 'retry: 2'],
    ['runner', "runner: './runner.mjs'"],
    ['sequence', 'sequence: { shuffle: true }'],
    ['tagsFilter', "tags: [{ name: 'slow' }], tagsFilter: ['!slow']"],
    ['passWithNoTests', 'passWithNoTests: true'],
    ['dangerouslyIgnoreUnhandledErrors', 'dangerouslyIgnoreUnhandledErrors: true'],
  ])
    assert.throws(
      () => covered(t, { config: `${include}, ${setting}` }),
      new RegExp(`${PROJECT}: the Vitest setting .*${name}`, 'u'),
      setting
    );
  // The same filter from a plugin, and from the command of the lane.
  const plugin = "{ name: 'x', config: () => ({ test: { testNamePattern: /^other/ } }) }";
  assert.throws(
    () => covered(t, { source: `export default { plugins: [${plugin}], test: { ${include} } };` }),
    /testNamePattern/u
  );
  assert.throws(
    () => covered(t, { invocation: { vitestOptions: ['--testNamePattern=other'] } }),
    /testNamePattern/u
  );
});
