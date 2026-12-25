// CHK-26: an authenticator counts only when the import resolves to its pinned declaration, its refusal
// has to stop the method, and the denied test has to run the real one.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  F,
  ROUTE,
  TEST,
  forecastEntry,
  routeProblems,
  withForecast,
} from './fixtures/server-mutation-check/forecast.mjs';

const CRON = 'apps/web/src/app/api/cron';
const ALLOW = 'export function authorizeCronRequest(_a: object) { return {}; }\n';
const IMPORT = "import { authorizeCronRequest } from '../../_auth';";
const DENIAL = 'if (!ingress) {';
const problems = (t, [before, after], files = {}, testText = TEST) => {
  assert.ok(ROUTE.includes(before), before);
  const route = ROUTE.replace(before, () => after);
  return routeProblems(withForecast(t, route, testText, files), [forecastEntry()]);
};

for (const [name, change, files] of [
  [
    'an alias of the pinned one',
    [IMPORT, "import { authorizeCronRequest as admit } from '../../_auth';"],
  ],
  [
    'a barrel that leads to the pinned one',
    [IMPORT, IMPORT.replace('_auth', 'guards')],
    { [`${CRON}/guards.ts`]: "export { authorizeCronRequest } from './_auth';\n" },
  ],
  ['a refusal beside another reason', [DENIAL, 'if (!ingress || closed) {']],
])
  test(`CHK-26 pins: accepts ${name}`, t => {
    const [before, after] = change;
    const renamed = after.includes(' as admit')
      ? ROUTE.replace('= authorizeCronRequest(', '= admit(')
      : ROUTE;
    const root = withForecast(
      t,
      renamed.replace(before, () => after),
      TEST,
      files
    );
    assert.deepEqual(routeProblems(root, [forecastEntry()]), []);
  });

for (const [name, change, files] of [
  [
    'the same name from another module',
    [IMPORT, IMPORT.replace('../../_auth', './allow')],
    { [`${F}/allow.ts`]: ALLOW },
  ],
  [
    'another function under the name',
    [IMPORT, "import { allow as authorizeCronRequest } from '../../_auth';"],
    { [`${CRON}/_auth.ts`]: ALLOW.replace('authorizeCronRequest', 'allow') },
  ],
  [
    'a barrel that leads elsewhere',
    [IMPORT, IMPORT.replace('_auth', 'guards')],
    {
      [`${CRON}/guards.ts`]: "export { allow as authorizeCronRequest } from './allow';\n",
      [`${CRON}/allow.ts`]: ALLOW.replace('authorizeCronRequest', 'allow'),
    },
  ],
])
  test(`CHK-26 pins: refuses ${name}`, t =>
    assert.deepEqual(problems(t, change, files), [
      'authenticator not called in the method or its direct core',
    ]));

for (const [name, change] of [
  ['an ignored result', [DENIAL, 'if (closed) {']],
  ['a condition turned round', [DENIAL, 'if (ingress) {']],
  ['a refusal with a way out', [DENIAL, 'if (!ingress && !dry) {']],
  ['a refusal that only sometimes returns', [DENIAL, 'if (!ingress) {\n    if (!dry)']],
  [
    'a return inside a callback',
    [DENIAL, 'if (!ingress) {\n    later(() => {\n      return;\n    });\n  }\n  if (closed) {'],
  ],
  ['a refusal inside another condition', [DENIAL, 'if (live) if (!ingress) {']],
  [
    'a refusal inside a block of its own condition',
    [DENIAL, 'if (live) {\n    if (!ingress) return refusal();\n  }\n  if (closed) {'],
  ],
  [
    'a refusal inside a callback',
    [DENIAL, 'later(() => {\n    if (!ingress) return refusal();\n  });\n  if (closed) {'],
  ],
  ['a part of the result', ['const ingress =', 'const { ingress } =']],
])
  test(`CHK-26 pins: refuses ${name}`, t =>
    assert.deepEqual(problems(t, change), ['no denial return between authenticator and effect']));

const SAME = [IMPORT, IMPORT];
const REPLACED = ['denied test replaces the authenticator'];
const wrap = value => `vi.mock('../../_auth', async load => {
  const actual = await load();
  return { ...actual, authorizeCronRequest: ${value} };
});
`;
test('CHK-26 pins: accepts a mock that keeps the real authenticator', t => {
  const seen = `${wrap('vi.fn(actual.authorizeCronRequest)')}import { authorizeCronRequest as admit } from '../../_auth';\nexpect(vi.mocked(admit)).toHaveBeenCalledOnce();\n`;
  const kept = "vi.mock('../../_auth', async load => ({ ...(await load()), other: vi.fn() }));\n";
  for (const mock of [kept, seen, wrap('vi.fn(actual.authorizeCronRequest)')])
    assert.deepEqual(problems(t, SAME, {}, TEST + mock), []);
});

const own = "import { authorizeCronRequest as admit } from '../../_auth';\n";
for (const [name, mock] of [
  [
    'more in the factory than load and return',
    wrap('vi.fn(actual.authorizeCronRequest)').replace(
      '  return',
      '  actual.authorizeCronRequest = () => null;\n  return'
    ),
  ],
  [
    'a result given to the wrapped function',
    `${wrap('vi.fn(actual.authorizeCronRequest)')}${own}vi.mocked(admit).mockReturnValueOnce(null);\n`,
  ],
  [
    'a handle on the wrapped function that gets its result later',
    `${wrap('vi.fn(actual.authorizeCronRequest)')}${own}const auth = vi.mocked(admit);\nauth.mockReturnValue(null);\n`,
  ],
  [
    'a passing implementation',
    `${wrap('vi.fn(actual.authorizeCronRequest)')}${own}admit.withImplementation(() => null, run);\n`,
  ],
  [
    'a spy that gets its result later',
    "import * as guard from '../../_auth';\nconst spy = vi.spyOn(guard, 'authorizeCronRequest');\nspy.mockReturnValue(null);\n",
  ],
  [
    'a result given through a spy',
    "import * as guard from '../../_auth';\nvi.spyOn(guard, 'authorizeCronRequest').mockReturnValue(null);\n",
  ],
  ['a plain factory', "vi.mock('../../_auth', () => ({ authorizeCronRequest: vi.fn() }));\n"],
  ['no factory', "vi.mock('../../_auth');\n"],
  ['a factory that is a name', "vi.mock('../../_auth', factory);\n"],
  ['a spread of something else', "vi.mock('../../_auth', async load => ({ ...mocks }));\n"],
  ['a later spread', "vi.mock('../../_auth', async load => ({ ...(await load()), ...mocks }));\n"],
  [
    'a computed key',
    "vi.mock('../../_auth', async load => ({ ...(await load()), [name]: vi.fn() }));\n",
  ],
  ['another function in its place', wrap('vi.fn(actual.other)')],
  ['a module that is not named literally', "vi.mock(import('../../_auth'), () => ({}));\n"],
])
  test(`CHK-26 pins: refuses a denied test with ${name}`, t =>
    assert.deepEqual(problems(t, SAME, {}, TEST + mock), REPLACED));

test('CHK-26 pins: refuses a replacement in an imported support file', t => {
  const support = {
    [`${F}/route.test-support.ts`]:
      "import { vi } from 'vitest';\nvi.mock('../../_auth', () => ({ authorizeCronRequest: vi.fn() }));\n",
  };
  assert.deepEqual(problems(t, SAME, support, `import './route.test-support';\n${TEST}`), REPLACED);
});

// A helper is found by the import in the denied test, whatever its file is called.
const helper = (name, module) => ({
  [`${F}/${name}`]: `import { vi } from 'vitest';\nvi.mock('${module}', () => ({ authorizeCronRequest: vi.fn() }));\n`,
});
for (const name of ['test-support-mocks', 'mocks'])
  test(`CHK-26 pins: refuses a replacement in an imported helper named ${name}.ts`, t =>
    assert.deepEqual(
      problems(t, SAME, helper(`${name}.ts`, '../../_auth'), `import './${name}';\n${TEST}`),
      REPLACED
    ));

test('CHK-26 pins: accepts helpers that leave the authenticator alone, and imported data', t => {
  const files = {
    ...helper('test-support-mocks.ts', './other'),
    [`${F}/rows.json`]: '{ "a": 1 }\n',
  };
  const text = `import './test-support-mocks';\nimport rows from './rows.json';\n${TEST}`;
  assert.deepEqual(problems(t, SAME, files, text), []);
});

const MOCKS = helper('deep/mocks.ts', '../../../_auth');
for (const [name, files, extra] of [
  [
    'that a helper imports',
    {
      [`${F}/a.ts`]:
        "import { vi } from 'vitest';\nimport { set } from './deep/mocks';\nset(vi);\n",
    },
  ],
  [
    'that a helper re-exports',
    {
      [`${F}/a.ts`]: "export const rows = [];\nexport * from './b';\n",
      [`${F}/b.ts`]: "export { set } from './deep/mocks';\n",
    },
  ],
  [
    'that a helper loads for its effect',
    { [`${F}/a.ts`]: "import './deep/mocks';\nexport const rows = [];\n" },
  ],
  [
    'of helpers that import each other',
    { [`${F}/a.ts`]: "import './b';\nimport './deep/mocks';\n", [`${F}/b.ts`]: "import './a';\n" },
  ],
  [
    'in a workspace module that its package does not export',
    { [`${F}/a.ts`]: 'export {};\n' },
    "vi.mock('@interdomestik/gone/src/tenant', () => ({}));\n",
  ],
  ['in a helper named as .js', { [`${F}/a.ts`]: "import './deep/mocks.js';\n" }],
  [
    'under a .js name',
    { [`${F}/a.ts`]: 'export {};\n' },
    "vi.mock('../../_auth.js', () => ({}));\n",
  ],
])
  test(`CHK-26 pins: refuses a replacement ${name}`, t =>
    assert.deepEqual(
      problems(t, SAME, { ...MOCKS, ...files }, `import './a';\n${TEST}${extra ?? ''}`),
      REPLACED
    ));

for (const specifier of ['./gone', '@/gone', '@interdomestik/gone', './other'])
  test(`CHK-26 pins: refuses a denied test whose import ${specifier} is not found`, t => {
    const files = { ...helper('mocks.ts', './rows'), [`${F}/other.mts`]: 'export {};\n' };
    assert.deepEqual(problems(t, SAME, files, `import '${specifier}';\n${TEST}`), [
      `denied test or its helper imports a file that is not found: ${specifier}`,
    ]);
  });

test('CHK-26 pins: does not follow what a production module imports', t => {
  const files = { [`${F}/core.ts`]: "import { x } from './gone';\nexport const y = x;\n" };
  assert.deepEqual(problems(t, SAME, files, `import { y } from './core';\n${TEST}`), []);
});

for (const file of ['mocks.mts', 'mocks.cts', 'mocks.mjs', 'mocks.cjs'])
  test(`CHK-26 pins: reads an imported helper named ${file}`, t =>
    assert.deepEqual(
      problems(t, SAME, helper(file, '../../_auth'), `import './${file}';\n${TEST}`),
      REPLACED
    ));
