// CHK-26: the guards of machine routes beyond an imported authenticator call. Every accepted form has
// planted gaps beside it that stay findings.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  ROUTE,
  TEST,
  planted,
  problems,
  status,
  testOf,
} from './fixtures/server-mutation-check/planted-route.mjs';

const SWITCH = 'apps/web/src/lib/switch.ts';
planted(
  'closed switch',
  { authentication: 'closed-switch' },
  {
    [SWITCH]: 'export const CLOSED = true;\n',
    [ROUTE]: `import { NextResponse } from 'next/server';
import { CLOSED } from '@/lib/switch';
import { runEffect } from './_core';
const refusal = () => NextResponse.json({ code: 'CLOSED' }, { status: 503 });
export async function POST(request: Request) {
  if (CLOSED) return refusal();
  await runEffect(await request.json());
  return NextResponse.json({});
}
`,
    [TEST]: testOf(status(503)),
  },
  [
    ['an opened switch', SWITCH, 'CLOSED = true', 'CLOSED = false', /constant switch/u],
    [
      'a switch from the environment',
      SWITCH,
      'CLOSED = true',
      "CLOSED = process.env.X !== '1'",
      /constant switch/u,
    ],
    ['a variable switch', SWITCH, 'export const', 'export let', /constant switch/u],
    [
      'work before the switch',
      ROUTE,
      '  if (CLOSED)',
      '  await runEffect();\n  if (CLOSED)',
      /constant switch/u,
    ],
    [
      'a local switch',
      ROUTE,
      "import { CLOSED } from '@/lib/switch';",
      'const CLOSED = true;',
      /constant switch/u,
    ],
    ['a missing switch', ROUTE, '  if (CLOSED) return refusal();\n', '', /constant switch/u],
    [
      'work in the refusal',
      ROUTE,
      'return refusal()',
      'return runEffect()',
      /only return a refusal/u,
    ],
    ['a test without the status', TEST, 'toBe(503)', 'toBe(200)', /no 503 assertion/u],
    [
      'a test without the effect',
      TEST,
      'expect(effect).not.',
      'expect(vi.fn()).not.',
      /zero-call/u,
    ],
  ]
);

planted(
  'secret compared in the route',
  { authentication: 'secret-header' },
  {
    [ROUTE]: `import { defineRoute } from '@/lib/safe-route';
import { notFound } from 'next/navigation';
import { runEffect } from './_core';
const wrapped = defineRoute({ name: 'hook', handler: async () => runEffect() });
function isClosed(env: NodeJS.ProcessEnv) { return env.NODE_ENV === 'production'; }
export async function POST(req: Request) {
  if (isClosed(process.env)) return notFound();
  const secret = process.env.HOOK_SECRET;
  if (!secret || req.headers.get('x-hook-secret') !== secret) return notFound();
  return wrapped(req, {});
}
`,
    [TEST]: testOf(
      "  await expect(POST(request)).rejects.toThrow('NEXT_HTTP_ERROR_FALLBACK;404');"
    ),
  },
  [
    [
      'a missing check',
      ROUTE,
      "  if (!secret || req.headers.get('x-hook-secret') !== secret) return notFound();\n",
      '',
      /authenticator not called/u,
    ],
    ['a check that admits an unset secret', ROUTE, '!secret || ', '', /authenticator not called/u],
    ['a check on both conditions', ROUTE, '!secret ||', '!secret &&', /authenticator not called/u],
    ['a loose comparison', ROUTE, '!== secret', '!= secret', /authenticator not called/u],
    [
      'a secret in the source',
      ROUTE,
      'process.env.HOOK_SECRET',
      "'x'",
      /authenticator not called/u,
    ],
    [
      'a check that does not refuse',
      ROUTE,
      '!== secret) return notFound();',
      '!== secret) console.warn(1);',
      /does not refuse/u,
    ],
    [
      'work before the check',
      ROUTE,
      '  const secret =',
      '  await runEffect();\n  const secret =',
      /statement before the secret check/u,
    ],
    [
      'a closure that sees the request',
      ROUTE,
      'isClosed(process.env)',
      'isClosed(req as never)',
      /statement before the secret check/u,
    ],
    [
      'a closure that runs the effect',
      ROUTE,
      '{ return env.NODE_ENV',
      '{ void runEffect(); return env.NODE_ENV',
      /statement before the secret check/u,
    ],
    [
      'another effect behind the check',
      ROUTE,
      'async () => runEffect()',
      'async () => null',
      /not called after the secret check/u,
    ],
    ['a rejection with another error', TEST, 'FALLBACK;404', 'FALLBACK;500', /no 401\/403\/404/u],
    [
      'a rejection of another call',
      TEST,
      'expect(POST(request))',
      'expect(other(request))',
      /does not call that method|no 401/u,
    ],
    ['a negated rejection', TEST, '.rejects.toThrow', '.rejects.not.toThrow', /no 401\/403\/404/u],
  ]
);

const LIB = 'apps/web/src/lib/jobs.ts';
const LIBRARY_FILES = {
  [LIB]: "import { runEffect } from './work';\nexport const jobs = [() => runEffect()];\n",
  'apps/web/src/lib/work.ts': 'export async function runEffect() {}\n',
  [ROUTE]: `import { jobs } from '@/lib/jobs';
import { InngestCommHandler } from 'inngest';
function serve(options: object) { return { handle: new InngestCommHandler(options).createHandler() }; }
const handler = serve({ functions: jobs });
export async function POST(request: Request) { return handler.handle(request); }
`,
  [TEST]: testOf(status(401)).replace("vi.mock('./_core'", "vi.mock('@/lib/work'"),
};
planted('library', { authentication: 'library' }, LIBRARY_FILES, [
  [
    'a look-alike from another module',
    ROUTE,
    "from 'inngest'",
    "from './fake'",
    /no library authenticator/u,
  ],
  [
    'a local look-alike',
    ROUTE,
    'new InngestCommHandler(options).createHandler()',
    '(r: Request) => r',
    /no library authenticator/u,
  ],
  [
    'a method that skips the library',
    ROUTE,
    'return handler.handle(request);',
    'return new Response();',
    /no library authenticator/u,
  ],
  [
    'an effect that is not behind the library',
    LIB,
    "import { runEffect } from './work';",
    'const runEffect = () => null;',
    /effect import not resolvable/u,
  ],
  [
    'a test that replaces the library',
    TEST,
    "vi.mock('@/lib/work'",
    "vi.mock('inngest', () => ({}));\nvi.mock('@/lib/work'",
    /replaces the library/u,
  ],
  ['a test of a success', TEST, 'toBe(401)', 'toBe(200)', /no 401\/403\/404/u],
]);

test('CHK-26 library: passes through a dispatch function of the same file', t => {
  const route = LIBRARY_FILES[ROUTE].replace(
    'export async function POST(request: Request) { return handler.handle(request); }',
    'const dispatch = (request: Request) => handler.handle(request);\nexport async function POST(request: Request) { return dispatch(request); }'
  );
  assert.notEqual(route, LIBRARY_FILES[ROUTE]);
  assert.deepEqual(
    problems(t, { authentication: 'library' }, { ...LIBRARY_FILES, [ROUTE]: route }),
    []
  );
});
