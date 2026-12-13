import assert from 'node:assert/strict';
import test from 'node:test';

import { tree } from './fixtures/server-mutation-check/harness.mjs';
import { runSessionWriteCheck } from './session-write-check.mjs';

const api = 'apps/web/src/app/api';
const fixture = `${api}/fixture/route.ts`;
const core = `${api}/fixture/_core.ts`;
const leaf = `${api}/fixture/leaf.ts`;
const defineRoute = `
  import { defineRoute } from '@/lib/safe-route';
  export const POST = defineRoute({ name: 'fixture.write', method: 'POST',
    basis: { kind: 'self' }, subject: { type: 'none' }, handler: save });
`;
const nonSessionWrites = `
  export function PUT() {}
  export function PATCH() {}
  export function DELETE() {}
`;

function result(root) {
  const errors = [];
  const exit = runSessionWriteCheck(root, { error: message => errors.push(message), log() {} });
  return { exit, errors };
}

for (const [name, source, input, diagnostic] of [
  ['missing', './missing', {}, `Unresolved wildcard re-export: ./missing from ${fixture}`],
  ['empty', './_core', { [core]: '// no statements' }, `Empty wildcard input: ${core}`],
  ['unparseable', './_core', { [core]: 'export function write( {' }, `syntax error in ${core}:`],
  [
    'nested missing',
    './_core',
    { [core]: "export * from '@/lib/missing';" },
    `Unresolved wildcard re-export: @/lib/missing from ${core}`,
  ],
  [
    'missing workspace package export',
    '@interdomestik/fixture/subpath',
    {},
    `Unresolved wildcard re-export: @interdomestik/fixture/subpath from ${fixture}`,
  ],
]) {
  test(`rejects wildcard input with ${name} target beside a guarded write`, t => {
    const root = tree(t, {
      [fixture]: `${defineRoute}${nonSessionWrites}\nexport * from '${source}';`,
      ...input,
    });
    const { exit, errors } = result(root);
    assert.equal(exit, 2);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes(diagnostic), errors[0]);
  });
}

test('checks every wildcard sibling after resolving a guarded write', t => {
  const root = tree(t, {
    [fixture]: `
      export * from './_core';
      export * from './missing';
      ${nonSessionWrites}
    `,
    [core]: defineRoute,
  });
  assert.deepEqual(result(root), {
    exit: 2,
    errors: [
      `Session write origin check: Unresolved wildcard re-export: ./missing from ${fixture}`,
    ],
  });
});

for (const [name, source, input, diagnostic] of [
  ['missing', './missing', {}, `Unresolved wildcard re-export: ./missing from ${core}`],
  ['empty', './leaf', { [leaf]: '// no statements' }, `Empty wildcard input: ${leaf}`],
  ['unparseable', './leaf', { [leaf]: 'export function write( {' }, `syntax error in ${leaf}:`],
]) {
  test(`rejects a ${name} wildcard target behind a guarded named re-export`, t => {
    const root = tree(t, {
      [fixture]: "export { POST } from './_core';",
      [core]: `${defineRoute}\nexport * from '${source}';`,
      ...input,
    });
    const { exit, errors } = result(root);
    assert.equal(exit, 2);
    assert.equal(errors.length, 1);
    assert.ok(errors[0].includes(diagnostic), errors[0]);
  });
}

test('rejects broken wildcards behind a re-exported local import', t => {
  const root = tree(t, {
    [fixture]: "export { POST } from './_core';",
    [core]: "import { POST as write } from './leaf'; export { write as POST };",
    [leaf]: `${defineRoute}\nexport * from './missing';`,
  });
  assert.deepEqual(result(root), {
    exit: 2,
    errors: [`Session write origin check: Unresolved wildcard re-export: ./missing from ${leaf}`],
  });
});

test('validates a wildcard target even after visiting it through a named re-export', t => {
  const root = tree(t, {
    [fixture]: `${defineRoute}\nexport * from './_core'; export * from './leaf';`,
    [core]: "export { other } from './leaf';",
    [leaf]: '// no statements',
  });
  assert.deepEqual(result(root), {
    exit: 2,
    errors: [`Session write origin check: Empty wildcard input: ${leaf}`],
  });
});

test('accepts a complete named-export cycle and ignores type-only and external named exports', t => {
  const root = tree(t, {
    [fixture]: `
      export { POST } from './_core';
      export const marker = true;
      export type { HandlerContext } from './types';
      export { basename } from 'node:path';
    `,
    [core]: `${defineRoute}\nexport { marker } from './route'; export * from './leaf';`,
    [leaf]: 'export const other = true;',
    [`${api}/fixture/types.ts`]: `
      export type HandlerContext = { id: string };
      export * from './missing';
    `,
  });
  assert.deepEqual(result(root), { exit: 0, errors: [] });
});

test('accepts cyclic local and type-only wildcards and rejects unresolved external wildcards', t => {
  const route = `
    export * from './_core';
    export type * from './types';
  `;
  const files = {
    [core]: `${defineRoute}\nexport * from './route'; export * from './leaf';`,
    [`${api}/fixture/leaf.ts`]: 'export const other = true;',
    [`${api}/fixture/types.ts`]: 'export type HandlerContext = { id: string };',
  };
  assert.deepEqual(result(tree(t, { ...files, [fixture]: route })), { exit: 0, errors: [] });

  // An unresolved runtime wildcard can also supply POST, so F2 refuses the ambiguous export.
  const external = tree(t, { ...files, [fixture]: `${route}\nexport * from 'node:path';` });
  assert.deepEqual(result(external), {
    exit: 2,
    errors: [`Session write origin check: Unresolved route export: ${fixture}#POST`],
  });
});
