import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { json, tempDir, writeTree } from './fixtures/server-mutation-check/harness.mjs';
import { createParser, listSourceFiles, resolveModule, scanRoots } from './server-mutation/ast.mjs';
import { runSessionWriteCheck } from './session-write-check.mjs';

const src = 'apps/web/src';
const route = `${src}/app/api/probe/route.ts`;
const pkg = 'packages/probe';
const source = 'export const value = 1;\n';
const escaped = { name: 'ScanError', message: /outside the repository/u };
const absolute = { name: 'ScanError', message: /repository-relative/u };

function fixture(t, files = {}) {
  const parent = tempDir(t);
  const root = writeTree(path.join(parent, 'repo'), { [route]: source, ...files });
  const neighbor = writeTree(path.join(parent, 'repo-neighbor'), {
    'value.ts': source,
    'package.json': 'invalid JSON',
  });
  return { root, neighbor };
}

test('keeps in-root source discovery, relative and alias imports, exports and missing files', t => {
  const { root } = fixture(t, {
    [`${src}/value.ts`]: source,
    [`${src}/value.js`]: source,
    [`${pkg}/src/index.ts`]: source,
    [`${pkg}/package.json`]: json({ exports: { '.': { default: './src/index.ts' } } }),
  });
  symlinkSync('value.ts', path.join(root, src, 'linked.ts'));
  const parse = createParser(root);

  assert.deepEqual(scanRoots(root), [src, `${pkg}/src`]);
  assert.deepEqual(listSourceFiles(root, [src, 'missing']), [
    route,
    `${src}/linked.ts`,
    `${src}/value.js`,
    `${src}/value.ts`,
  ]);
  assert.equal(parse(`${src}/linked.ts`).text, source);
  assert.equal(parse(`${src}/missing/value.ts`), null);
  assert.equal(resolveModule(root, route, '../../../value'), `${src}/value.ts`);
  assert.equal(resolveModule(root, route, '@/value'), `${src}/value.ts`);
  assert.equal(resolveModule(root, route, '@/value', ['.js']), `${src}/value.js`);
  assert.equal(resolveModule(root, route, '@interdomestik/probe'), `${pkg}/src/index.ts`);
  assert.equal(resolveModule(root, route, '@/missing/value'), null);
  assert.equal(resolveModule(root, route, '@interdomestik/missing'), null);
});

test('refuses parent traversal and absolute candidates for source access and imports', t => {
  const { root, neighbor } = fixture(t);
  const outside = '../repo-neighbor/value.ts';
  const traversal = path.posix.relative(path.posix.dirname(route), outside.slice(0, -3));

  assert.throws(() => listSourceFiles(root, ['../repo-neighbor']), escaped);
  assert.throws(() => listSourceFiles(root, [neighbor]), absolute);
  assert.throws(() => createParser(root)(outside), escaped);
  assert.throws(() => createParser(root)(path.join(neighbor, 'value.ts')), absolute);
  assert.throws(() => resolveModule(root, route, traversal), escaped);
  assert.throws(() => resolveModule(root, route, path.join(neighbor, 'value.ts')), absolute);
});

test('refuses parent traversal and absolute package export targets', t => {
  const { root, neighbor } = fixture(t);
  writeTree(root, {
    [`${pkg}/package.json`]: json({
      exports: {
        './parent': '../../../repo-neighbor/value.ts',
        './absolute': path.join(neighbor, 'value.ts'),
      },
    }),
  });
  assert.throws(() => resolveModule(root, route, '@interdomestik/probe/parent'), escaped);
  assert.throws(() => resolveModule(root, route, '@interdomestik/probe/absolute'), absolute);
  assert.throws(() => resolveModule(root, route, `@/${neighbor}/value.ts`), absolute);
});

test('refuses source file and directory symlink escapes, including a missing child', t => {
  const { root, neighbor } = fixture(t);
  symlinkSync(path.join(neighbor, 'value.ts'), path.join(root, src, 'linked.ts'));
  symlinkSync(neighbor, path.join(root, src, 'outside'));

  assert.throws(() => createParser(root)(`${src}/linked.ts`), escaped);
  assert.throws(() => listSourceFiles(root, [`${src}/outside`]), escaped);
  assert.throws(() => resolveModule(root, route, '@/linked'), escaped);
  assert.throws(() => resolveModule(root, route, '@/outside/missing'), escaped);
});

test('refuses an escaping package manifest or exported source before reading it', t => {
  const { root, neighbor } = fixture(t, {
    [`${pkg}/package.json`]: json({ exports: { '.': './src/linked.ts' } }),
    [`${pkg}/src/local.ts`]: source,
    'packages/manifest/src/local.ts': source,
  });
  symlinkSync(path.join(neighbor, 'value.ts'), path.join(root, pkg, 'src/linked.ts'));
  symlinkSync(
    path.join(neighbor, 'package.json'),
    path.join(root, 'packages/manifest/package.json')
  );
  symlinkSync(neighbor, path.join(root, 'packages/outside'));

  assert.throws(() => resolveModule(root, route, '@interdomestik/probe'), escaped);
  assert.throws(() => resolveModule(root, route, '@interdomestik/manifest'), escaped);
  assert.throws(() => resolveModule(root, route, '@interdomestik/outside'), escaped);
  assert.throws(() => scanRoots(root), escaped);
});

test('reports an escaping re-export as a scanner input error', t => {
  const { root, neighbor } = fixture(t, { [route]: "export * from './linked';\n" });
  symlinkSync(path.join(neighbor, 'value.ts'), path.join(root, path.dirname(route), 'linked.ts'));
  const errors = [];
  const exit = runSessionWriteCheck(root, { log() {}, error: message => errors.push(message) });

  assert.equal(exit, 2);
  assert.equal(errors.length, 1);
  assert.match(errors[0], escaped.message);
});
