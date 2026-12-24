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
])
  test(`CHK-26 pins: refuses ${name}`, t =>
    assert.deepEqual(problems(t, change), ['no denial return between authenticator and effect']));

test('CHK-26 pins: refuses a denied test that replaces the authenticator', t => {
  const same = [IMPORT, IMPORT];
  const factory = "vi.mock('../../_auth', () => ({ authorizeCronRequest: vi.fn() }));\n";
  for (const mock of [factory, "vi.mock('../../_auth');\n"])
    assert.deepEqual(problems(t, same, {}, `${TEST}${mock}`), [
      'denied test replaces the authenticator',
    ]);
});
