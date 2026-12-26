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

for (const specifier of ['./gone.ts?raw', './gone?x', '@/gone?raw', './mocks.ts#x', './a#x?raw'])
  test(`CHK-26 imports: refuses an import that leads to no file: ${specifier}`, t =>
    assert.deepEqual(problems(t, `import '${specifier}';`), notFound(specifier)));
