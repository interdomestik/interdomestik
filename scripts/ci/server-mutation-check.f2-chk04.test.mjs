import assert from 'node:assert/strict';
import test from 'node:test';

import { ACTION, CORE, DEFINITION, definition } from './fixtures/server-mutation-check/f2-action.mjs';
import { fixtureCase, ids, registryOf, runCheck, tree } from './fixtures/server-mutation-check/harness.mjs';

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
  assert.deepEqual(ids(runCheck('CHK-04', tree(t, sources), { registry, approved })), []);
  for (const [path, code] of [
    [file, sources[file].replace('403', '401')],
    [testFile, sources[testFile].replace('403', '401')],
  ]) {
    assert.deepEqual(
      ids(runCheck('CHK-04', tree(t, { ...sources, [path]: code }), { registry, approved })),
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
