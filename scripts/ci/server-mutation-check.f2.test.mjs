import assert from 'node:assert/strict';
import test from 'node:test';

import {
  commit,
  fixtureCase,
  ids,
  json,
  registryOf,
  runCheck,
  runCli,
  tree,
  writeTree,
} from './fixtures/server-mutation-check/harness.mjs';
import {
  BASELINE,
  cleanBaseline,
  scenario,
  tree as cliTree,
} from './fixtures/server-mutation-check/cli-tree.mjs';

const ACTION = 'apps/web/src/actions/write.ts';
const CORE = 'apps/web/src/actions/core.ts';
const DEFINITION = `'use server';
import { z as schema } from 'zod';
import { defineAction as action } from '@/lib/safe-action';
const roles = ['staff'] as const;
const basis = { kind: 'role', roles } as const;
`;
const definition = input => `export const save = action({
  name: 'fixture.save', basis, input: ${input}, subject: { type: 'none' },
  handler: async () => 1,
});`;

test('discovers writing route files in all four extensions before filtering test files', t => {
  const files = {};
  const extensions = ['ts', 'tsx', 'js', 'jsx'];
  const routes = extensions.map((extension, index) => {
    const file = `apps/web/src/app/api/${['test', 'tests', 'fixtures', 'test-support'][index]}/route.${extension}`;
    files[file] = ['POST', 'PUT', 'PATCH', 'DELETE']
      .map(method => `export async function ${method}() { await db.insert(thing).values(raw); }`)
      .join('\n');
    files[file.replace('route.', 'route.test.')] = files[file];
    return file;
  });
  const root = tree(t, files);
  const routeCheck = runCheck('CHK-04', root);
  assert.equal(routeCheck.units.route, 16);
  assert.deepEqual(new Set(routeCheck.findings.map(f => f.file)), new Set(routes));
  const writes = runCheck('CHK-05', root);
  assert.equal(writes.units, 16);
  assert.deepEqual(new Set(writes.findings.map(f => f.file)), new Set(routes));
});

test('direct, named and star exports resolve runtime values separately from types', t => {
  const dir = 'apps/web/src/actions';
  const root = tree(t, {
    [ACTION]: "'use server'; export type save = string; export const save = async () => 1;",
    [CORE]:
      'export type save = string; export type Only = never; export const save = async () => 1;',
    [`${dir}/named.ts`]: "'use server'; export { save, type Only } from './core';",
    [`${dir}/star.ts`]: "'use server'; export * from './core';",
    [`${dir}/types.ts`]:
      "'use server'; type Other = number; export { Other }; export type * from './core';",
    [`${dir}/unknown.ts`]: "'use server'; export { save } from './missing';",
    'apps/web/src/app/api/t/route.tsx':
      "export type POST = string; export { save as POST } from '../../../actions/core';",
  });
  const result = runCheck('CHK-04', root);
  assert.deepEqual(result.units, { export: 4, route: 1 });
  assert.deepEqual(
    new Set(ids(result)),
    new Set([
      ...['write', 'named', 'star', 'unknown'].map(name => `${dir}/${name}.ts#save`),
      'apps/web/src/app/api/t/route.tsx#POST',
    ])
  );
});

test('CHK-04 recursively validates real Zod aliases, array/tuple elements and every union arm', t => {
  const closed = 'schema.strictObject({ v: schema.string() })';
  const loose = 'schema.object({ v: schema.string() })';
  const cases = [
    [`schema.strictObject({ field: schema.string().or(${closed}) })`, true],
    [`schema.strictObject({ field: schema.string().or(${loose}) })`, false],
    [`schema.strictObject({ field: ${loose}.or(schema.string()) })`, false],
    [
      `schema.strictObject({ field: schema.array(schema.tuple([${closed}, schema.number()])) })`,
      true,
    ],
    [`schema.strictObject({ field: schema.array(schema.tuple([${loose}])) })`, false],
    [`schema.strictObject({ field: schema.tuple([schema.string()], ${loose}) })`, false],
    [`schema.strictObject({ field: schema.union([schema.string(), ${loose}]) })`, false],
    [`schema.strictObject({ field: schema.string().and(schema.string()) })`, false],
    [`schema.strictObject({ field: schema.string().invented() })`, false],
    [`schema.strictObject({ field: bogus.strictObject({}) })`, false],
    ['closed.extend(extension)', true],
    ['closed.extend({ field: loose })', false],
    ['loop', false],
  ];
  const extras = `
    const closed = ${closed}; const loose = ${loose};
    const extension = { field: closed.optional() };
    const loop = schema.strictObject({ loop });
    const bogus = { strictObject: () => ({}) };
  `;
  for (const [input, accepted] of cases) {
    const root = tree(t, { [ACTION]: DEFINITION + extras + definition(input) });
    assert.equal(runCheck('CHK-04', root).findings.length, accepted ? 0 : 1, input);
  }
});

test('CHK-04 requires a role list and validates every declared route part', t => {
  const route = 'apps/web/src/app/api/write/route.js';
  const setup = "import { z } from 'zod'; import { defineRoute } from '@/lib/safe-route';";
  const def = parts => `export const PATCH = defineRoute({ name: 'fixture.patch', method: 'PATCH',
    basis: { kind: 'self' }, subject: { type: 'none' }, handler: async () => 1, ${parts} });`;
  for (const [parts, good] of [
    ['', true],
    ['body: z.strictObject({ a: z.string() }), query: z.strictObject({})', true],
    ['params: z.object({})', false],
    ['query: missing', false],
    ['body: z.strictObject({ a: z.string().or(z.looseObject({})) })', false],
  ]) {
    assert.equal(
      runCheck('CHK-04', tree(t, { [route]: setup + def(parts) })).findings.length,
      good ? 0 : 1
    );
  }
  for (const basis of [
    '{}',
    "{ kind: 'role' }",
    "{ kind: 'role', roles: unknown }",
    "{ kind: 'role', roles: ['unlisted'] }",
  ]) {
    const source =
      DEFINITION.replace("{ kind: 'role', roles }", basis) + definition('schema.strictObject({})');
    assert.deepEqual(ids(runCheck('CHK-04', tree(t, { [ACTION]: source }))), [`${ACTION}#save`]);
  }
});

test('CHK-04 machine entries bind the trusted implementation and denial contract', t => {
  const file = 'apps/web/src/app/api/machine/route.ts';
  const testFile = file.replace('route.ts', 'route.test.ts');
  const sources = {
    [file]: 'export async function POST() { return new Response(null, { status: 403 }); }',
    [testFile]:
      "import { POST } from './route'; it('denies', async () => { expect((await POST()).status).toBe(403); });",
  };
  const registry = registryOf([
    {
      id: 'machine',
      kind: 'route',
      module: file,
      method: 'POST',
      deniedTest: { path: testFile, title: 'denies' },
    },
  ]);
  const approved = { root: tree(t, sources), registry };
  assert.deepEqual(ids(runCheck('CHK-04', tree(t, sources), registry, approved)), []);
  for (const [path, code] of [
    [file, sources[file].replace('403', '401')],
    [testFile, sources[testFile].replace('403', '401')],
  ]) {
    assert.deepEqual(
      ids(runCheck('CHK-04', tree(t, { ...sources, [path]: code }), registry, approved)),
      [`${file}#POST`]
    );
  }
});

test('#2370: four projected action forwarders require the reviewed projector and canonical cores', t => {
  const source = fixtureCase('office-contact');
  const entry = 'apps/web/src/actions/office-agent-contact.ts';
  const core = 'apps/web/src/actions/office-agent-contact.core.ts';
  const predicate = 'apps/web/src/lib/safe-action.types.ts';
  const valid = runCheck('CHK-04', tree(t, source));
  assert.equal(valid.units.export, 4);
  assert.deepEqual(ids(valid), []);
  for (const [file, before, after, count] of [
    [entry, 'createContactCore(input)', 'createContactCore({ ...input })', 1],
    [core, 'const result = await pending;', 'observe(); const result = await pending;', 4],
    [
      core,
      "import { isRefusalCode } from '@/lib/safe-action.types';",
      "import { isRefusalCode } from './substitute';",
      4,
    ],
    [predicate, "typeof code === 'string'", "typeof code !== 'string'", 4],
    [core, 'createContactCore = defineAction', 'createContactCore = otherFactory', 1],
    [core, 'input: z.strictObject({ caseId, createKey:', 'input: z.object({ caseId, createKey:', 1],
    [entry, "'./office-agent-contact.core'", "'./missing'", 4],
  ]) {
    assert.ok(source[file].includes(before), before);
    const modified = tree(t, { ...source, [file]: source[file].replace(before, after) });
    assert.equal(runCheck('CHK-04', modified).findings.length, count, after);
  }
});

test('#2386: only the reviewed tenant-bound select, planner and explicit mapped row qualify', t => {
  const source = fixtureCase('renewal-notice');
  const dir = 'packages/domain-membership-billing/src';
  const queue = `${dir}/renewal-notices/queue.ts`;
  const plan = `${dir}/renewal-notices/plan.ts`;
  const calendar = `${dir}/port/calendar.ts`;
  const accepted = runCheck('CHK-05', tree(t, source));
  assert.equal(accepted.units, 1);
  assert.deepEqual(ids(accepted), []);
  for (const [file, before, after] of [
    [queue, 'eq(subscriptions.tenantId, tenantId)', 'eq(subscriptions.tenantId, user.tenantId)'],
    [queue, 'planned.map(notice => ({', 'planned.map(notice => ({ ...notice,'],
    [
      queue,
      'tenantId,\n          memberUserId:',
      'tenantId: notice.tenantId,\n          memberUserId:',
    ],
    [queue, "from './plan';", "from './other';"],
    [
      plan,
      'skopjeDate(subscription.currentPeriodEnd as Date)',
      'String(subscription.currentPeriodEnd)',
    ],
    [calendar, "timeZone: 'Europe/Skopje'", "timeZone: 'UTC'"],
  ]) {
    assert.ok(source[file].includes(before), before);
    const modified = tree(t, { ...source, [file]: source[file].replace(before, after) });
    assert.match(runCheck('CHK-05', modified).findings[0]?.message, /not a parse/u, after);
  }
});

test('CHK-05 checks both .or() operands at the spread site', t => {
  for (const [field, allowed] of [
    ['z.string().or(z.strictObject({ a: z.string() }))', true],
    ['z.string().or(z.object({ a: z.string() }))', false],
    ['z.object({ a: z.string() }).or(z.string())', false],
  ]) {
    const root = tree(t, {
      [CORE]: `import { z } from 'zod'; const input = z.strictObject({ field: ${field} });
      export async function write(raw) { await db.insert(thing).values({ ...input.parse(raw) }); }`,
    });
    assert.equal(runCheck('CHK-05', root).findings.length, allowed ? 0 : 1, field);
  }
});

test('CHK-04 binds the imported action dependency and its recursive dependencies', t => {
  const entry = 'apps/web/src/actions/activities/get-lead.ts';
  const core = 'apps/web/src/actions/activities/get-lead.core.ts';
  const domain = 'packages/domain-activities/src/get-lead.ts';
  const helper = 'packages/domain-activities/src/access.ts';
  const imported =
    "import { getLeadActivitiesCore as getLeadActivitiesDomain } from '@interdomestik/domain-activities/get-lead';";
  const files = {
    [entry]: "'use server'; export { getLeadActivitiesCore } from './get-lead.core';",
    [core]: `${imported}
      export async function getLeadActivitiesCore(leadId: string) {
        return getLeadActivitiesDomain({ leadId });
      }`,
    'packages/domain-activities/package.json': '{"exports":{"./get-lead":"./src/get-lead.ts"}}',
    [domain]: `import { activityActorOf } from './access';
      export async function getLeadActivitiesCore(input: unknown) {
        return activityActorOf(input);
      }`,
    [helper]: `import { getLeadActivitiesCore } from './get-lead';
      export function activityActorOf(input: unknown) {
        return input ? [input] : getLeadActivitiesCore({});
      }`,
  };
  const id = `${entry}#getLeadActivitiesCore`;
  const baseline = withLegacy('report', 'report', [id]);
  const { repo, baseSha } = scenario(t, cliTree(baseline, files), cliTree(baseline, files));
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  for (const patch of [
    {
      [core]: files[core].replace(
        imported,
        'const getLeadActivitiesDomain = async (_input: unknown) => [];'
      ),
    },
    { [helper]: files[helper].replace('[input]', '[]') },
  ]) {
    writeTree(repo, { ...files, ...patch });
    const { code, report } = runCli(repo, ['--base', baseSha]);
    assert.equal(code, 1);
    assert.deepEqual(report.checks['CHK-04'].tamper, [`CHK-04#inventory-rebound:${id}`]);
  }
});

test('CHK-05 binds assignments to the grandfathered engagement write value', t => {
  const file = 'apps/web/src/app/api/cron/_engagement-email-sends.ts';
  const source = `export async function updateEngagementSend(authority, dedupeKey, values) {
    await withTenantAuthority(authority, async tx => {
      await tx.update(engagementEmailSends).set(values).where(eq(engagementEmailSends.dedupeKey, dedupeKey));
    });
  }`;
  const files = { [file]: source };
  const [id] = ids(runCheck('CHK-05', tree(t, files)));
  assert.ok(id);
  const baseline = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id] } });
  const { repo, baseSha } = scenario(t, cliTree(baseline, files), cliTree(baseline, files));
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  writeTree(repo, {
    [file]: source.replace('await tx', "values = { ...values, status: 'skipped' }; await tx"),
  });
  const { code, report } = runCli(repo, ['--base', baseSha]);
  assert.equal(code, 1);
  assert.deepEqual(report.checks['CHK-05'].tamper, [`CHK-05#inventory-rebound:${id}`]);
});

test('CHK-05 authenticates Zod roots, shorthand member factories and nested spread paths', t => {
  const write = (scope, value = 'S.parse(raw)') =>
    `export async function write(raw) { ${scope} await db.insert(thing).values({ ...${value} }); }`;
  const imported = "import { z as actual } from 'zod';";
  const fake = 'const z = { ...actual, strictObject: actual.looseObject };';
  const shorthand = 'const field = z.string(); const S = z.strictObject({ field });';
  for (const [source, count] of [
    [
      imported + write('const field = actual.string(); const S = actual.strictObject({ field });'),
      0,
    ],
    [imported + fake + write(shorthand), 1],
    [imported + write(fake + shorthand), 1],
    [
      imported +
        fake +
        write('const field = z.string(); const S = actual.strictObject({ field });'),
      1,
    ],
    [
      imported +
        fake +
        write(
          'const S = actual.strictObject({ field: z.strictObject({ x: actual.string() }) });',
          'S.parse(raw).field'
        ),
      1,
    ],
    ["import { z } from 'zod';" + write('const { z } = raw; ' + shorthand), 1],
  ]) {
    assert.equal(runCheck('CHK-05', tree(t, { [CORE]: source })).findings.length, count, source);
  }
});

test('CHK-04 refuses intervening mutations of NOTE_ROLES and resolved schema shapes', t => {
  const source = DEFINITION.replace('const roles', 'const NOTE_ROLES').replace(
    "kind: 'role', roles",
    "kind: 'role', roles: NOTE_ROLES"
  );
  const notes = definition('schema.strictObject({})');
  const entries = ['save', 'create', 'update', 'remove', 'pin']
    .map(name =>
      notes.replace('const save', `const ${name}`).replace('fixture.save', `fixture.${name}`)
    )
    .join('\n');
  const file = 'apps/web/src/actions/member-notes.ts';
  const roles = effects => runCheck('CHK-04', tree(t, { [file]: source + effects + entries }));
  assert.equal(roles('').findings.length, 0);
  assert.equal(roles('NOTE_ROLES.pop(); NOTE_ROLES.pop();').findings.length, 5);
  assert.equal(roles("const alias = NOTE_ROLES; alias.push('agent');").findings.length, 5);
  const shape = effects =>
    runCheck(
      'CHK-04',
      tree(t, {
        [ACTION]:
          DEFINITION +
          'const fields = { a: schema.string() };' +
          effects +
          definition('schema.strictObject(fields)'),
      })
    );
  assert.equal(shape('').findings.length, 0);
  for (const effect of [
    'fields.extra = schema.looseObject({});',
    'Object.assign(fields, { extra: schema.looseObject({}) });',
    'const alias = fields; alias.extra = schema.looseObject({});',
  ]) {
    assert.match(shape(effect).findings[0]?.message, /unresolved object shape/u);
  }
});

test('CHK-04 retains container kinds when checking refinements', t => {
  for (const [field, allowed] of [
    ['schema.array(schema.string()).refine(() => true)', false],
    ['schema.string().array().nullable().refine(() => true)', false],
    ['schema.tuple([schema.string()]).refine(() => true)', false],
    ['schema.string().or(schema.number()).refine(() => true)', false],
    ["schema.enum(['x', 'y']).optional().refine(() => true)", false],
    ['schema.string().optional().refine(value => value !== "")', true],
    ['schema.array(schema.string()).max(5)', true],
  ]) {
    const source = DEFINITION + definition(`schema.strictObject({ a: ${field} })`);
    assert.equal(
      runCheck('CHK-04', tree(t, { [ACTION]: source })).findings.length,
      allowed ? 0 : 1,
      field
    );
  }
});

test('CHK-04 validates every canonical normalizer in the runtime catalogue form', t => {
  const module = 'apps/web/src/lib/safe-action.normalizers.ts';
  const setup = DEFINITION + "import { actionNormalizers } from '@/lib/safe-action.normalizers';";
  const catalogue = args => `schema.object({
    claimId: schema.string().check(actionNormalizers.trim).min(1),
    message: schema.string().check(${args}).max(2000).refine(value => value.length > 0),
    kind: schema.enum(['a', 'b']),
    count: schema.int().positive().optional(),
    tags: schema.array(schema.string()).max(5),
    pair: schema.tuple([schema.string(), schema.number()]),
    choice: schema.union([schema.literal('x'), schema.strictObject({ y: schema.boolean() })]),
    when: schema.date().nullable().readonly(),
  }).strict()`;
  for (const [args, allowed] of [
    ['actionNormalizers.trim, actionNormalizers.toLowerCase', true],
    ['actionNormalizers.trim, actionNormalizers.toLowerCase, actionNormalizers.normalizeNFC', true],
    ['actionNormalizers.trim, actionNormalizers.unlisted', false],
    ['() => {}, actionNormalizers.toLowerCase', false],
    ['actionNormalizers.trim, ...others', false],
    ['', false],
  ]) {
    const root = tree(t, {
      [module]: 'export const actionNormalizers = Object.freeze({});',
      [ACTION]: setup + definition(catalogue(args)),
    });
    assert.equal(runCheck('CHK-04', root).findings.length, allowed ? 0 : 1, args);
  }
});

const ACTION_ID = `${ACTION}#save`;
const legacyAction = "'use server'; export { save } from './core';";
const oldCore = 'export async function save() { return 1; }';
const withLegacy = (mode04 = 'report', mode05 = 'report', items = [ACTION_ID]) =>
  cleanBaseline({
    'CHK-04': { mode: mode04, exhausted: !items.length, items },
    'CHK-05': { mode: mode05 },
  });

test('real CLI rejects synthetic item approvals for both baselines in every mode combination', t => {
  for (const mode04 of ['report', 'fail']) {
    for (const mode05 of ['report', 'fail']) {
      const base = withLegacy(mode04, mode05);
      const files = { [ACTION]: legacyAction, [CORE]: oldCore };
      const changed = withLegacy(mode04, mode05, [ACTION_ID, `${ACTION}#another`]);
      const write = 'export function save(raw) { return db.insert(thing).values(raw); }';
      const root = tree(t, { [CORE]: write });
      const [writeId] = ids(runCheck('CHK-05', root));
      changed.checks['CHK-05'] = {
        ...base.checks['CHK-05'],
        exhausted: false,
        items: [writeId, writeId],
      };
      changed.exceptions = ['CHK-04', 'CHK-05'].map(check => ({
        check,
        item: changed.checks[check].items.at(-1),
        kind: 'added',
        approvedBy: 'owner',
        date: '2026-12-13',
        ref: 'synthetic fixture',
      }));
      const { repo, baseSha, headSha } = scenario(
        t,
        cliTree(base, files),
        cliTree(changed, {
          ...files,
          [CORE]: write,
        })
      );
      for (const flags of [[], ['--enforcing']]) {
        const scan = runCli(repo, ['--base', baseSha, '--head', headSha, ...flags]);
        assert.equal(scan.code, 1);
        for (const id of ['CHK-04', 'CHK-05'])
          assert.ok(scan.report.checks[id].tamper.some(item => item.startsWith(`${id}#added:`)));
      }
    }
  }
});

test('real CLI refuses retained stale IDs, same-ID retargets and same-site replacements', t => {
  const base = withLegacy();
  const files = { [ACTION]: legacyAction, [CORE]: oldCore };
  const { repo, baseSha } = scenario(t, cliTree(base, files), cliTree(base, files));
  for (const [patch, marker] of [
    [{ [ACTION]: null }, 'stale-or-ambiguous'],
    [
      { [ACTION]: legacyAction.replace('./core', './new'), 'apps/web/src/actions/new.ts': oldCore },
      'inventory-rebound',
    ],
    [{ [CORE]: oldCore.replace('return 1', 'return 2') }, 'inventory-rebound'],
  ]) {
    writeTree(repo, { ...files, 'apps/web/src/actions/new.ts': null, ...patch });
    const scan = runCli(repo, ['--base', baseSha, '--enforcing']);
    assert.equal(scan.code, 1);
    assert.deepEqual(scan.report.checks['CHK-04'].tamper, [`CHK-04#${marker}:${ACTION_ID}`]);
  }
  writeTree(repo, { [ACTION]: null, [BASELINE]: json(withLegacy('report', 'report', [])) });
  const scan = runCli(repo, ['--base', baseSha, '--enforcing']);
  assert.equal(scan.code, 0);
  assert.deepEqual(scan.report.checks['CHK-04'].tamper, []);
});

test('real CLI compares committed candidates to the pinned inventory and the first parent', t => {
  const base = withLegacy();
  const files = { [ACTION]: legacyAction, [CORE]: oldCore };
  const removed = withLegacy('report', 'report', []);
  const { repo, baseSha, headSha } = scenario(
    t,
    cliTree(base, files),
    cliTree(removed, { ...files, [ACTION]: null })
  );
  const trial = runCli(repo, ['--base', baseSha, '--head', headSha]);
  assert.equal(trial.code, 0);
  const pin = ['--inventory', baseSha, '--binding-digest', trial.report.inventory.bindingDigest];
  const later = commit(repo, { ...files, [BASELINE]: json(base) });
  const refused = runCli(repo, ['--base', headSha, '--head', later, ...pin]);
  assert.equal(refused.code, 1);
  assert.ok(refused.report.checks['CHK-04'].tamper.includes(`CHK-04#parent-added:${ACTION_ID}`));
  assert.equal(runCli(repo, ['--base', baseSha, '--head', later, ...pin]).code, 2);
  const wrongPin = runCli(repo, [
    '--base',
    headSha,
    '--head',
    later,
    '--inventory',
    baseSha,
    '--binding-digest',
    '0'.repeat(64),
  ]);
  assert.equal(wrongPin.code, 2);
  assert.match(wrongPin.report.errors[0], /differs from the trusted pin/u);
});

test('real CLI rejects a single added CHK-05 occurrence and same-ID write replacement', t => {
  const first = `export function save(a) {
    db.insert(thing).values({ ...a, value: 1 });
    db.insert(thing).values({ ...a, value: 2 });
  }`;
  const [id, duplicate] = ids(runCheck('CHK-05', tree(t, { [CORE]: first })));
  assert.equal(id, duplicate);
  const base = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id, id] } });
  const { repo, baseSha } = scenario(
    t,
    cliTree(base, { [CORE]: first }),
    cliTree(base, { [CORE]: first })
  );
  for (const [source, marker] of [
    [first.replace('value: 2', 'value: 3'), 'inventory-rebound'],
    [first.replace('value: 2', 'value: 1'), 'stale-or-ambiguous'],
  ]) {
    writeTree(repo, { [CORE]: source });
    const scan = runCli(repo, ['--base', baseSha]);
    assert.equal(scan.code, 1);
    assert.ok(scan.report.checks['CHK-05'].tamper.includes(`CHK-05#${marker}:${id}`));
  }
  const shrunk = cleanBaseline({ 'CHK-05': { exhausted: false, items: [id] } });
  writeTree(repo, {
    [CORE]: first.replace('db.insert(thing).values({ ...a, value: 2 });', ''),
    [BASELINE]: json(shrunk),
  });
  assert.equal(runCli(repo, ['--base', baseSha]).code, 0);
  writeTree(repo, {
    [CORE]: first,
    [BASELINE]: json(cleanBaseline({ 'CHK-05': { exhausted: false, items: [id, id, id] } })),
  });
  assert.equal(runCli(repo, ['--base', baseSha]).code, 1);
});

test('real CLI requires the exhausted check to remain present and protects both coverage floors', t => {
  const base = cleanBaseline({
    'CHK-04': { coverageMin: { export: 1 } },
    'CHK-05': { coverageMin: 1 },
  });
  const files = {
    [ACTION]: DEFINITION + definition('schema.strictObject({})'),
    [CORE]: 'export function save() { db.insert(thing).values({ value: 1 }); }',
  };
  const changed = cleanBaseline();
  delete changed.checks['CHK-04'];
  changed.exceptions = ['CHK-04', 'CHK-05'].map(check => ({
    check,
    item: check === 'CHK-04' ? '#check' : '#coverageMin',
    kind: check === 'CHK-04' ? 'downgrade' : 'count',
    approvedBy: 'owner',
    ref: 'synthetic',
    date: '2026-12-13',
  }));
  const { repo, baseSha } = scenario(t, cliTree(base, files), cliTree(changed, files));
  const scan = runCli(repo, ['--base', baseSha]);
  assert.equal(scan.code, 1);
  assert.deepEqual(scan.report.checks['CHK-04'].tamper, ['CHK-04#removed-check']);
  assert.deepEqual(scan.report.checks['CHK-05'].tamper, ['CHK-05#lowered-coverageMin']);
});
