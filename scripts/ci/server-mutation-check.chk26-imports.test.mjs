// CHK-26: which imports of a denied test run a file, as measured with the repository's own Vitest. Only
// `?raw` alone counts as text; a query that may run the file, or is not known, is followed as code.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import {
  F,
  ROUTE,
  TEST,
  forecastEntry,
  routeProblems,
  withForecast,
} from './fixtures/server-mutation-check/forecast.mjs';
import { REPO_ROOT } from './fixtures/server-mutation-check/harness.mjs';

const REPLACED = ['denied test replaces the authenticator'];
const notFound = specifier => [
  `denied test or its helper imports a file that is not found: ${specifier}`,
];
const MOCKS = {
  [`${F}/mocks.ts`]:
    "import { vi } from 'vitest';\nexport type Context = { a: number };\nexport const value = 1;\nexport default value;\nvi.mock('../../_auth', () => ({ authorizeCronRequest: vi.fn() }));\n",
};
const problems = (t, head, files = MOCKS) =>
  routeProblems(withForecast(t, ROUTE, `${head}\n${TEST}`, files), [forecastEntry()]);
// A test helper between the denied test and the mocks.
const viaHelper = (t, line) =>
  problems(t, "import './a';", {
    ...MOCKS,
    [`${F}/a.ts`]: `import { vi } from 'vitest';\n${line}\nexport const rows = [vi];\n`,
  });

for (const line of [
  "import { type Context } from './mocks';",
  "import type { Context } from './mocks';",
  "import { type Context, type Context as Other } from './mocks';",
  "export { type Context } from './mocks';",
  "export type { Context } from './mocks';",
])
  test(`CHK-26 imports: only types are taken, so nothing runs: ${line}`, t => {
    assert.deepEqual(problems(t, line), []);
    assert.deepEqual(viaHelper(t, line), []);
  });

for (const line of [
  "import {} from './mocks';",
  "export {} from './mocks';",
  "import { type Context, value } from './mocks';",
  "import { value, type Context } from './mocks';",
  "import first, { type Context } from './mocks';",
  "import * as all from './mocks';",
  "export { type Context, value } from './mocks';",
  "export * as all from './mocks';",
  "import { type Context } from './mocks';\nimport './mocks';",
])
  test(`CHK-26 imports: still followed: ${line.replace('\n', ' ')}`, t => {
    assert.deepEqual(problems(t, line), REPLACED);
    assert.deepEqual(viaHelper(t, line), REPLACED);
  });

// With this option an import of types alone would stay an import that runs the file.
test('CHK-26 imports: no configuration of the repository keeps type-only imports', () => {
  const folder = '{apps,packages}/*';
  const files = fs.globSync(
    ['tsconfig*.json', `${folder}/tsconfig*.json`, `${folder}/src/**/tsconfig*.json`],
    { cwd: REPO_ROOT }
  );
  assert.ok(files.includes('apps/web/tsconfig.json'));
  const keeps = files.filter(file =>
    /verbatimModuleSyntax|preserveValueImports|importsNotUsedAsValues/u.test(
      fs.readFileSync(path.join(REPO_ROOT, file), 'utf8')
    )
  );
  assert.deepEqual(keeps, []);
});

for (const line of [
  "import sample from './route.ts?raw';",
  "import sample from './route?raw';",
  "import sample from './mocks.ts?raw';",
  "import sample from './mocks.js?raw';",
  "export { default } from './mocks.ts?raw';",
])
  test(`CHK-26 imports: the text of a file runs nothing: ${line}`, t => {
    assert.deepEqual(problems(t, line), []);
    assert.deepEqual(viaHelper(t, line), []);
  });

test('CHK-26 imports: reading a file as text does not hide its import as code', t => {
  const text = "import sample from './mocks.ts?raw';\n";
  assert.deepEqual(problems(t, `${text}import './mocks';`), REPLACED);
  assert.deepEqual(problems(t, `${text}import './mocks.ts?x';`), REPLACED);
});

for (const query of [
  '?',
  '?x',
  '?raw=1',
  '?RAW',
  '?%72aw',
  '?raw#x',
  '?raw&x',
  '?x&raw',
  '?inline',
  '?url',
  '?worker',
  '?v=1',
])
  test(`CHK-26 imports: a query other than ?raw is followed as code: ${query}`, t => {
    for (const name of ['./mocks', './mocks.ts', './mocks.js'])
      assert.deepEqual(problems(t, `import '${name}${query}';`), REPLACED);
  });

for (const specifier of [
  './route.mjs?raw',
  './route.mjs?x',
  './mocks.ts/?raw',
  './gone.ts?raw',
  './gone?x',
  '@/gone?raw',
  './mocks.ts#x',
  './a#x?raw',
])
  test(`CHK-26 imports: refuses an import that leads to no file: ${specifier}`, t =>
    assert.deepEqual(problems(t, `import '${specifier}';`), notFound(specifier)));

// Which endings find a file with the extension on the left, as Vite resolved them for all pairs.
const ENDINGS = ['', '.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
const FOUND = {
  '.ts': ['', '.ts', '.js', '.jsx'],
  '.tsx': ['', '.tsx', '.js', '.jsx'],
  '.mts': ['', '.mts', '.mjs'],
  '.cts': ['.cts', '.cjs'],
  '.js': ['', '.js'],
  '.jsx': ['', '.jsx'],
  '.mjs': ['', '.mjs'],
  '.cjs': ['.cjs'],
};
const MOCK = MOCKS[`${F}/mocks.ts`].replace('export type Context = { a: number };\n', '');
for (const [extension, found] of Object.entries(FOUND))
  test(`CHK-26 imports: a query import finds a ${extension} file as Vite does`, t => {
    const files = { [`${F}/one${extension}`]: MOCK };
    for (const ending of ENDINGS) {
      const name = `./one${ending}`;
      const hit = found.includes(ending);
      const at = query => problems(t, `import '${name}${query}';`, files);
      assert.deepEqual(at('?raw'), hit ? [] : notFound(`${name}?raw`), name);
      assert.deepEqual(at('?x'), hit ? REPLACED : notFound(`${name}?x`), name);
    }
  });

const PLAIN = 'export {};\n';
const several = name => [
  `denied test or its helper imports a name that fits several files: ${name}`,
];
for (const [name, other] of [
  ['./one', 'one.mjs'],
  ['./one', 'one.tsx'],
  ['./one', 'one.json'],
  ['./one', 'one/index.ts'],
  ['./one?x', 'one.mjs'],
  ['./one?raw', 'one/index.mjs'],
  ['./one.mjs', 'one.mts'],
])
  test(`CHK-26 imports: refuses ${name} when one.ts stands beside ${other}`, t => {
    const files = { [`${F}/one.ts`]: PLAIN, [`${F}/${other}`]: PLAIN };
    assert.deepEqual(problems(t, `import '${name}';`, files), several(name));
    const helper = { ...files, [`${F}/a.ts`]: `import '${name}';\n` };
    assert.deepEqual(problems(t, "import './a';", helper), several(name));
  });

test('CHK-26 imports: a full file name is one file, whatever stands beside it', t => {
  const files = { [`${F}/one.ts`]: PLAIN, [`${F}/one.mjs`]: MOCK };
  for (const query of ['', '?x']) {
    assert.deepEqual(problems(t, `import './one.ts${query}';`, files), []);
    assert.deepEqual(problems(t, `import './one.mjs${query}';`, files), REPLACED);
  }
});

test('CHK-26 imports: a folder is found by its index', t => {
  const index = MOCK.replace('../../_auth', '../../../_auth');
  const files = { [`${F}/deep/index.mjs`]: index, [`${F}/deep.ts`]: PLAIN };
  assert.deepEqual(problems(t, "import './deep/?x';", files), REPLACED);
});

test('CHK-26 imports: refuses a workspace package with a query', t => {
  const button = { 'packages/ui/package.json': '{"exports":{"./button":"./src/button.ts"}}' };
  const files = { ...button, 'packages/ui/src/button.ts': PLAIN };
  assert.deepEqual(problems(t, "import '@interdomestik/ui/button';", files), []);
  for (const name of ['ui/button?raw', 'ui/button?x', 'ui?raw', 'domain-ai/models.js?raw'])
    assert.deepEqual(
      problems(t, `import sample from '@interdomestik/${name}';`, files),
      notFound(`@interdomestik/${name}`)
    );
});

test('CHK-26 imports: the text of a module under the app root is found', t => {
  const files = { 'apps/web/src/lib/refusals.mjs': 'export const a = 1;\n' };
  assert.deepEqual(problems(t, "import text from '@/lib/refusals?raw';", files), []);
});
