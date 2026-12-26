// The mutation part of the new-violations check on small git repositories: the real mutation scanner
// judges a base and a head. The screen scanner is replaced by a clean report.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { byCodeUnit } from './server-mutation/ast.mjs';
import { BLOCKING, refused, render, run, scan } from './new-violations-check.mjs';
import {
  BASELINE,
  REGISTRY,
  cleanBaseline,
  scenario,
  tree,
} from './fixtures/server-mutation-check/cli-tree.mjs';
import { F, ROUTE, TEST, forecastEntry } from './fixtures/server-mutation-check/forecast.mjs';
import { json, pageEntry, registryOf, tempDir } from './fixtures/server-mutation-check/harness.mjs';

const ACTIONS = 'apps/web/src/actions/old.ts';
const WRITE = 'packages/domain-x/src/write.ts';
const PAGE_ENTRY = pageEntry('page-home', 'apps/web/src/app/page.tsx');
const registry = (...entries) => json(registryOf([PAGE_ENTRY, ...entries]));
const exported = n => `export async function ${n}() { return 1; }\n`;
const action = name => `'use server';\n${name.map(exported).join('')}`;
const write = value =>
  `import { db, things } from './db';\nexport async function f(body: any) { await db.insert(things).values(${value}); }\n`;
const listed = (id, items) => ({ [id]: { exhausted: undefined, items } });
const BASE_BASELINE = cleanBaseline(listed('CHK-04', [`${ACTIONS}#listed`]));

const BASE = tree(BASE_BASELINE, {
  [ACTIONS]: action(['listed', 'unlisted']),
  [WRITE]: write('{ id: body.id }'),
  [REGISTRY]: registry(forecastEntry()),
  [`${F}/route.ts`]: ROUTE,
  [`${F}/route.test.ts`]: TEST,
});
const O = 'apps/web/src/app/api/cron/other';
const other = (extra = {}) =>
  forecastEntry({
    id: 'other',
    module: `${O}/route.ts`,
    deniedTest: { ...forecastEntry().deniedTest, path: `${O}/route.test.ts` },
    ...extra,
  });

async function judged(t, head, before = {}) {
  const { repo, baseSha, headSha } = scenario(t, { ...BASE, ...before }, head);
  const screen = ({ base, head: to }) =>
    JSON.stringify({
      status: 'ok',
      errors: [],
      bootstrap: false,
      base,
      head: to,
      checks: Object.fromEntries(
        BLOCKING.map(id => [
          id,
          { fixed: [], tamper: [], findingCount: 0, units: 1, digest: 'c'.repeat(64) },
        ])
      ),
      findings: Object.fromEntries(BLOCKING.map(id => [id, []])),
    });
  const scanner = (kind, revisions, ...rest) =>
    kind === 'screen' ? screen(revisions) : scan(kind, revisions, ...rest);
  const argv = ['--base', baseSha, '--head', headSha, '--repo', repo];
  const results = await run([...argv, '--report-dir', tempDir(t)], scanner);
  return { refused: refused(results), text: render(results).join('\n') };
}

const EFFECT = '  const ingress = authorizeCronRequest(';
const DENIAL = /const ingress = authorizeCronRequest\(\{[\s\S]*?\n {2}\}\n/u;
const PASSES = {
  'an unrelated change next to old findings': { [ACTIONS]: `${BASE[ACTIONS]}// note\n` },
  'a changed body of a registered route': {
    [`${F}/route.ts`]: `${ROUTE}\n// note\nexport const dynamic = 'force-dynamic';\n`,
  },
  'more assertions in its denied test': {
    [`${F}/route.test.ts`]: `${TEST}\ndescribe('more', () => {});\n`,
  },
  'a denied test that moves to another file': {
    [`${F}/route.test.ts`]: null,
    [`${F}/route.denied.test.ts`]: TEST,
    [REGISTRY]: registry(
      forecastEntry({
        deniedTest: { ...forecastEntry().deniedTest, path: `${F}/route.denied.test.ts` },
      })
    ),
  },
  'a route that goes with its entry': {
    [`${F}/route.ts`]: null,
    [`${F}/route.test.ts`]: null,
    [REGISTRY]: registry(),
  },
};
for (const [name, head] of Object.entries(PASSES))
  test(`mutation checks: ${name} passes`, async t => {
    const result = await judged(t, head);
    assert.equal(result.refused, false, result.text);
  });

const regrown = {
  ...BASE_BASELINE,
  checks: {
    ...BASE_BASELINE.checks,
    'CHK-04': {
      ...BASE_BASELINE.checks['CHK-04'],
      items: [`${ACTIONS}#listed`, `${ACTIONS}#third`].sort(byCodeUnit),
    },
  },
  exceptions: [
    {
      check: 'CHK-04',
      item: `${ACTIONS}#third`,
      kind: 'added',
      approvedBy: 'owner',
      ref: 'self',
      date: '2026-12-24',
    },
  ],
};
const REFUSED = {
  // The first attempt of WP-02 let this pass with a notice only.
  'a machine route that registers itself, guard and denied test included': [
    {
      [`${O}/route.ts`]: ROUTE,
      [`${O}/route.test.ts`]: TEST,
      [REGISTRY]: registry(forecastEntry(), other()),
    },
    /CHK-04 new: machine route registers itself: .*cron\/other\/route\.ts#GET/u,
  ],
  'a self-registered route under an entry that exists already': [
    { [`${O}/route.ts`]: ROUTE, [`${O}/route.test.ts`]: TEST, [REGISTRY]: registry(other()) },
    /machine route registers itself/u,
  ],
  'a machine route without an entry': [
    { [`${O}/route.ts`]: ROUTE },
    /CHK-04 new: .*cron\/other\/route\.ts#GET/u,
  ],
  'an entry that names another effect': [
    { [REGISTRY]: registry(forecastEntry({ effect: 'logCrmForecastSnapshotSchedulerResult' })) },
    /machine route changes its registry entry/u,
  ],
  'an entry that names another guard': [
    { [REGISTRY]: registry(forecastEntry({ authentication: 'library' })) },
    /machine route changes its registry entry/u,
  ],
  'an entry that leaves while the route stays': [
    { [REGISTRY]: registry() },
    /machine route leaves the registry but stays/u,
  ],
  'a registered route without its guard': [
    { [`${F}/route.ts`]: ROUTE.replace(DENIAL, 'const ingress = {};\n') },
    /#route:authenticator not called/u,
  ],
  'work before the guard': [
    { [`${F}/route.ts`]: ROUTE.replace(EFFECT, `  await record();\n${EFFECT}`) },
    /#route:call before the authenticator: record/u,
  ],
  'a denied test without its status': [
    { [`${F}/route.test.ts`]: TEST.replace('toBe(401)', 'toBe(200)') },
    /#route:no 401\/403\/404/u,
  ],
  'a new action outside the wrapper': [
    { [ACTIONS]: action(['listed', 'unlisted', 'third']) },
    /CHK-04 new: .*old\.ts#third/u,
  ],
  'a new action that the head lists and approves itself': [
    { [ACTIONS]: action(['listed', 'unlisted', 'third']), [BASELINE]: json(regrown) },
    /CHK-04 new: .*old\.ts#third/u,
  ],
  'an action in a file that only sounds like test support': [
    { 'apps/web/src/actions/latest-support-ticket.ts': action(['ticket']) },
    /CHK-04 new: .*latest-support-ticket\.ts#ticket/u,
  ],
  'a repaired action that stays on the list': [
    { [ACTIONS]: action(['unlisted']) },
    /CHK-04 repaired, remove its baseline line/u,
  ],
  'request data spread into a write': [{ [WRITE]: write('{ ...body }') }, /CHK-05 new: /u],
  'request data as the write': [{ [WRITE]: write('body') }, /CHK-05 new: /u],
};
for (const [name, [head, expected]] of Object.entries(REFUSED))
  test(`mutation checks: ${name} is refused`, async t => {
    const result = await judged(t, head);
    assert.equal(result.refused, true, result.text);
    assert.match(result.text, expected);
  });

test('mutation checks: a registered route whose guard was never proven may not change', async t => {
  const unproven = ROUTE.replace(EFFECT, `  await record();\n${EFFECT}`);
  const worse = unproven.replace('await record();', 'await record(request);');
  const before = { [`${F}/route.ts`]: unproven };
  const result = await judged(t, { [`${F}/route.ts`]: worse }, before);
  assert.equal(result.refused, true, result.text);
  assert.match(result.text, /registered route changed while its guard is not proven/u);
  const elsewhere = await judged(t, { [ACTIONS]: `${BASE[ACTIONS]}// note\n` }, before);
  assert.equal(elsewhere.refused, false, elsewhere.text);
});

const wrapped = (name, basis) => `'use server';
import { defineAction } from '@/lib/safe-action';
import { z } from 'zod';
export const save = defineAction({ name: ${name}, basis: ${basis}, input: z.strictObject({ id: z.string() }), subject: { type: 'none' }, handler: async () => 1 });
`;
test('mutation checks: an old finding may not turn into another problem', async t => {
  const file = 'apps/web/src/actions/save.ts';
  const before = { [file]: wrapped('NAME', "{ kind: 'self' }") };
  const worse = await judged(t, { [file]: wrapped("'save'", "{ kind: 'nobody' }") }, before);
  assert.equal(worse.refused, true, worse.text);
  assert.match(worse.text, /CHK-04 new: .*save\.ts#save \(/u);
});

test('mutation checks: a changed implementation behind an unlisted finding is printed', async t => {
  const text = BASE[ACTIONS].replace('unlisted() { return 1; }', 'unlisted() { return 2; }');
  const result = await judged(t, { [ACTIONS]: text });
  assert.equal(result.refused, false, result.text);
  assert.match(result.text, /::notice::CHK-04 changed behind an old entry.*old\.ts#unlisted/u);
});

test('mutation checks: a method that only refused may not start to work, but may close', async t => {
  const file = 'apps/web/src/app/api/closed/route.ts';
  const refuse =
    'function no(): Response {\n  return new Response(null, { status: 405 });\n}\nexport const PUT = no;\n';
  const live =
    "import { save } from './save';\nexport async function PUT() {\n  return save();\n}\n";
  const opened = await judged(t, { [file]: live }, { [file]: refuse });
  assert.equal(opened.refused, true, opened.text);
  assert.match(opened.text, /CHK-04 new: .*closed\/route\.ts#PUT/u);
  const closed = await judged(t, { [file]: refuse }, { [file]: live });
  assert.equal(closed.refused, false, closed.text);
});

const CLOSED = 'apps/web/src/app/api/closed/route.ts';
const PRELUDE = `import { NextResponse } from 'next/server';
const defaults: ResponseInit = { status: 200 };
const both: [string, ResponseInit] = ['OK', { status: 200 }];
function reply(_body: string, _options: ResponseInit) {
  return new Response('OK');
}
`;
const returns = value => ({
  [CLOSED]: `${PRELUDE}export function PUT() {\n  return ${value};\n}\n`,
});
const answers = options => returns(`new Response('OK', ${options})`);
for (const [name, options] of [
  ['a spread behind the status', '{ status: 405, ...defaults }'],
  ['a second status', "{ status: 405, 'status': 200 }"],
  ['a computed key behind the status', "{ status: 405, ['status']: 200 }"],
  ['a status that is not a number', '{ status: defaults.status }'],
  ['a status of success', '{ status: 200 }'],
  ['a number that Node turns into success', '{ status: 65736 }'],
])
  test(`mutation checks: a refusing method may not get ${name}`, async t => {
    const result = await judged(t, answers(options), answers('{ status: 405 }'));
    assert.equal(result.refused, true, result.text);
    assert.match(result.text, /CHK-04 new: .*closed\/route\.ts#PUT/u);
  });

for (const [name, value] of [
  ['a helper that ignores its options', "reply('OK', { status: 405 })"],
  ['spread arguments', 'new Response(...both, { status: 405 })'],
  ['spread arguments of a JSON answer', 'NextResponse.json(...both, { status: 405 })'],
])
  test(`mutation checks: a refusing method may not answer through ${name}`, async t => {
    const result = await judged(t, returns(value), answers('{ status: 405 }'));
    assert.equal(result.refused, true, result.text);
    assert.match(result.text, /CHK-04 new: .*closed\/route\.ts#PUT/u);
  });

test('mutation checks: a method that still only refuses may change how it says so', async t => {
  const json = ['Response', 'NextResponse'].map(name => `${name}.json({}, { status: 404 })`);
  const forms = [
    ...json.map(returns),
    ...['{ status: 503 }', '{ ...defaults, status: 404 }'].map(answers),
  ];
  for (const form of forms) {
    const result = await judged(t, form, answers('{ status: 405 }'));
    assert.equal(result.refused, false, result.text);
  }
});

test('an earlier report never stands in for a scanner that did not start', async t => {
  const file = path.join(tempDir(t), 'report.json');
  fs.writeFileSync(file, JSON.stringify({ exit: 1, status: 'ok', errors: [] }));
  const cwd = process.cwd();
  process.chdir(tempDir(t));
  try {
    // From an empty folder the scanner module does not load and node ends with 1.
    const revisions = { base: 'a'.repeat(40), head: 'b'.repeat(40) };
    await assert.rejects(scan('mutation', revisions, '.', file), /no report/u);
  } finally {
    process.chdir(cwd);
  }
});
