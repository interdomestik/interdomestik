import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

import { REPO_ROOT, tree } from './fixtures/server-mutation-check/harness.mjs';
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
const unguarded = `
  import { auth as sessionAuth } from '@/lib/auth';
  export async function write(request) {
    const session = await sessionAuth.api.getSession({ headers: request.headers });
    if (!session) return Response.json({}, { status: 401 });
    return save(session.user.id);
  }
`;

function result(root) {
  const errors = [];
  const exit = runSessionWriteCheck(root, { error: message => errors.push(message), log() {} });
  return { exit, errors };
}

test('rejects missing input', () => {
  assert.match(result().errors.join(), /Repository root is required/u);
  assert.equal(result().exit, 2);
});

for (const [name, input, error] of [
  ['empty tree', {}, /No route files/u],
  ['empty route input', { [fixture]: '\n' }, /Empty route input/u],
  ['unparseable route', { [fixture]: 'export function POST( {' }, /syntax error/u],
  [
    'unparseable re-export',
    { [fixture]: "export { write as PATCH } from './_core';", [core]: 'export function write( {' },
    /syntax error/u,
  ],
  [
    'valid but empty scan',
    { [fixture]: 'export function GET() { return Response.json({}); }' },
    /No session write exports/u,
  ],
]) {
  test(`rejects ${name}`, t => {
    const { exit, errors } = result(tree(t, input));
    assert.equal(exit, 2);
    assert.match(errors.join(), error);
  });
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

test('fails an unguarded cookie write re-exported from a core beside a guarded method', t => {
  const root = tree(t, {
    [fixture]: `${defineRoute}\nexport { write as PATCH } from './_core';`,
    [core]: unguarded,
  });
  const { exit, errors } = result(root);
  assert.equal(exit, 1);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /_core\.ts:\d+: PATCH .* requires defineRoute or guardSessionWrite/u);
});

test('follows JavaScript route re-exports and namespace aliases to the handler', t => {
  const js = `${api}/js`;
  const root = tree(t, {
    [fixture]: defineRoute,
    [`${js}/route.js`]: `
      import * as core from './core';
      export const PATCH = core.write;
      export { write as DELETE } from './core';
    `,
    [`${js}/core.js`]: unguarded,
  });
  const { exit, errors } = result(root);
  assert.equal(exit, 1);
  assert.equal(errors.length, 2);
  assert.match(errors[0], /PATCH .*\/api\/js\/route\.js requires/u);
  assert.match(errors[1], /DELETE .*\/api\/js\/route\.js requires/u);
});

for (const [name, handler] of [
  [
    'a wrapper call',
    `const wrap = handler => request => handler(request);
    export const PATCH = wrap(write);`,
  ],
  [
    'a conditional export',
    `const useWriter = process.env.USE_WRITER === 'true';
    const methodNotAllowed = () => new Response(null, { status: 405 });
    export const PATCH = useWriter ? write : methodNotAllowed;`,
  ],
]) {
  test(`fails an unguarded session write behind ${name}`, t => {
    const root = tree(t, {
      [fixture]: `${defineRoute}
        import { write } from './_core';
        ${handler}
      `,
      [core]: unguarded,
    });
    const { exit, errors } = result(root);
    assert.equal(exit, 1);
    assert.equal(errors.length, 1);
    assert.match(errors[0], /PATCH .*\/api\/fixture\/route\.ts has an unclassified handler export/u);
  });
}

test('passes direct, preflight and defineRoute guards while recognizing non-session writes', t => {
  const root = tree(t, {
    [fixture]: `${defineRoute}\nexport { PATCH, DELETE } from './_core';`,
    [core]: `
      import { auth } from '@/lib/auth';
      import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
      import { guardSessionWrite as guard } from '@/lib/safe-route.origins';
      export async function PATCH(request) {
        const refusal = guard(request, '/api/fixture', 'application/json');
        if (refusal) return refusal;
        const session = await auth.api.getSession({ headers: request.headers });
        return save(session);
      }
      export const DELETE = withMemberAcceptance(save, {
        preflight: request => guard(request, '/api/fixture', 'application/json'),
      });
    `,
    [`${api}/public/route.ts`]: `
      import { auth } from '@/lib/auth';
      export function GET() { return auth.api.getSession(); }
      export async function PUT(request) { return save(await validateToken(request)); }
    `,
  });
  assert.deepEqual(result(root), { exit: 0, errors: [] });
});

test('fails a late guard, a discarded result and a callback bound to the wrong module', t => {
  const root = tree(t, {
    [fixture]: `
      import { auth } from '@/lib/auth';
      import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
      import { guardSessionWrite } from '@/lib/safe-route.origins';
      import { guardSessionWrite as fakeGuard } from './other';
      export async function POST(request) {
        const session = await auth.api.getSession();
        const refusal = guardSessionWrite(request, '/api/fixture');
        if (refusal) return refusal;
        return save(session);
      }
      export async function PUT(request) {
        guardSessionWrite(request, '/api/fixture');
        const session = await auth.api.getSession();
        return save(session);
      }
      export const DELETE = withMemberAcceptance(save, {
        preflight: request => fakeGuard(request, '/api/fixture'),
      });
    `,
  });
  const { exit, errors } = result(root);
  assert.equal(exit, 1);
  assert.equal(errors.length, 3);
});

test('fails a shadowed guard and a guard that evaluates an effectful argument', t => {
  const root = tree(t, {
    [fixture]: `
      import { auth } from '@/lib/auth';
      import { guardSessionWrite } from '@/lib/safe-route.origins';
      export async function POST(request) {
        const refusal = guardSessionWrite(request, '/api/fixture');
        if (refusal) return refusal;
        function guardSessionWrite() { return null; }
        return save(await auth.api.getSession());
      }
      export async function PATCH(request) {
        const refusal = guardSessionWrite(request, computeRoute());
        if (refusal) return refusal;
        return save(await auth.api.getSession());
      }
    `,
  });
  assert.equal(result(root).errors.length, 2);
  assert.equal(result(root).exit, 1);
});

test('fails writes using cached, lazy, or aliased session readers', t => {
  const root = tree(t, {
    [fixture]: defineRoute,
    [`${api}/cached/route.js`]: `
      import { getCachedSession } from '@/lib/auth.server';
      export async function PUT() { return save(await getCachedSession()); }
    `,
    [`${api}/lazy/route.ts`]: `
      import { getSessionSafe } from '@/components/shell/session';
      export async function PATCH() { return save(await getSessionSafe('fixture')); }
    `,
    [`${api}/alias/route.ts`]: `
      export async function DELETE() {
        const { auth } = await import('@/lib/auth.core');
        const { getSession } = auth.api;
        return save(await getSession());
      }
    `,
  });
  const { exit, errors } = result(root);
  assert.equal(exit, 1);
  assert.equal(errors.length, 3);
});

test('fails closed when a mutable alias supplies the route export', t => {
  const root = tree(t, {
    [fixture]: `${defineRoute}\nlet writer = POST; writer = unguarded; export { writer as PATCH };`,
  });
  const { exit, errors } = result(root);
  assert.equal(exit, 2);
  assert.match(errors.join(), /Unstable route export/u);
});

test('a retired session POST is scanned and fails when it gains a write', t => {
  const register = `${api}/register/route.ts`;
  const limiter = 'apps/web/src/lib/rate-limit.ts';
  const retired = readFileSync(path.join(REPO_ROOT, register), 'utf8');
  const input = {
    [fixture]: defineRoute,
    [register]: retired,
    [limiter]: readFileSync(path.join(REPO_ROOT, limiter), 'utf8'),
    'apps/web/src/lib/rate-limit.core.ts': `
      export async function enforceRateLimit() { return incrementCounter(); }
    `,
  };
  assert.equal(result(tree(t, input)).exit, 0);
  input[register] = retired.replace(
    'return NextResponse.json(\n',
    'await unknownEffect(); return NextResponse.json(\n'
  );
  assert.equal(result(tree(t, input)).exit, 1);
});

test('recognizes the read-only attestation and fails a write in its delegated observer', t => {
  const observer = 'apps/web/src/features/health/runtime-attestation.ts';
  const input = { [fixture]: defineRoute };
  for (const file of [`${api}/health/route.ts`, `${api}/health/attestation-core.ts`, observer]) {
    input[file] = readFileSync(path.join(REPO_ROOT, file), 'utf8');
  }
  assert.deepEqual(result(tree(t, input)), { exit: 0, errors: [] });
  input[observer] = input[observer].replace(
    'const observation =',
    'await unknownEffect(); const observation ='
  );
  const { exit, errors } = result(tree(t, input));
  assert.equal(exit, 1);
  assert.match(errors.join(), /POST .*\/api\/health\/route\.ts requires/u);
});
