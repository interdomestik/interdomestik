// CHK-04 and CHK-26: a refusal states its status as three plain digits from 400 to 599. Node converts the
// number it is given (65736 becomes 200), so a comparison of any other number proves nothing.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ONLY_REFUSES } from './server-mutation/chk04.mjs';
import { forecastEntry, routeProblems } from './fixtures/server-mutation-check/forecast.mjs';
import { fixtureCase, runCheck, tree } from './fixtures/server-mutation-check/harness.mjs';

const CLOSED = 'apps/web/src/app/api/closed/route.ts';
const OPEN = 'route method is neither a trusted machine entry nor a literal defineRoute export';
const messages = (t, response) => {
  const text = `import { NextResponse } from 'next/server';\nexport function PUT() {\n  return ${response};\n}\n`;
  return runCheck('CHK-04', tree(t, { [CLOSED]: text })).findings.map(({ message }) => message);
};
const forms = status => [
  `new Response('OK', { status: ${status} })`,
  `Response.json({}, { status: ${status} })`,
  `NextResponse.json({}, { status: ${status} })`,
];

test('the platform turns 65736 into a success', () => {
  assert.equal(new Response('OK', { status: 65736 }).status, 200);
});

for (const status of ['400', '405', '410', '499', '500', '503', '599', '(405)', '405 as number'])
  test(`CHK-04 refusal: accepts the status ${status}`, t => {
    for (const form of forms(status)) assert.deepEqual(messages(t, form), [ONLY_REFUSES]);
  });

for (const status of [
  '65736',
  '65941',
  '66036',
  '131272',
  '600',
  '999',
  '1000',
  '4050',
  '399',
  '200',
  '0',
  '405.5',
  '405.0',
  '4.05e2',
  '1e999',
  '0x195',
  '0o625',
  '0b110010101',
  '0x100c8',
  '4_05',
  '65_736',
  '405n',
  '-405',
  '+405',
  '~405',
  '405 + 65331',
  "'405'",
  '`405`',
  '[405]',
])
  test(`CHK-04 refusal: does not accept the status ${status}`, t => {
    for (const form of forms(status)) assert.deepEqual(messages(t, form), [OPEN]);
  });

test('CHK-26: a closed-410 route states 410 in plain digits', t => {
  const S = 'apps/web/src/app/api/simple-register/route.ts';
  const files = fixtureCase('simple-register');
  const title = 'returns gone because the endpoint is retired';
  const entry = {
    ...forecastEntry(),
    module: S,
    method: 'POST',
    authentication: 'closed-410',
    deniedTest: { path: S.replace('.ts', '.test.ts'), title },
  };
  const written = status => ({
    ...files,
    [S]: files[S].replace('{ status: 410 }', `{ status: ${status} }`),
  });
  assert.deepEqual(routeProblems(tree(t, written('410')), [entry]), []);
  for (const status of ['65946', '0x19a', '410.0', '4_10', '411'])
    assert.deepEqual(routeProblems(tree(t, written(status)), [entry]), [
      'closed-410 return is not a literal 410 response',
    ]);
});
