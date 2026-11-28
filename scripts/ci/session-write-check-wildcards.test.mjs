import assert from 'node:assert/strict';
import test from 'node:test';

import { tree } from './fixtures/server-mutation-check/harness.mjs';
import { runSessionWriteCheck } from './session-write-check.mjs';

const api = 'apps/web/src/app/api';
const fixture = `${api}/fixture/route.ts`;
const core = `${api}/fixture/_core.ts`;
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

test('accepts complete cyclic local, external and type-only wildcard exports', t => {
  const root = tree(t, {
    [fixture]: `
      export * from './_core';
      export * from 'node:path';
      export type * from './types';
    `,
    [core]: `${defineRoute}\nexport * from './route'; export * from './leaf';`,
    [`${api}/fixture/leaf.ts`]: 'export const other = true;',
    [`${api}/fixture/types.ts`]: 'export type HandlerContext = { id: string };',
  });
  assert.deepEqual(result(root), { exit: 0, errors: [] });
});
