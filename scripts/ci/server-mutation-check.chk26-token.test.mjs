// CHK-26: what may stand before a token check, where the check may live, and how its test proves it.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  D,
  ROUTE,
  TEST,
  planted,
  problems,
  status,
  testOf,
} from './fixtures/server-mutation-check/planted-route.mjs';

const CORE = 'packages/domain-x/src/leave.ts';
const TOKENS = 'packages/database/src/public-token-tenant.ts';
const HASH = 'packages/domain-x/src/hash.ts';
const DATABASE = '../../../../../../packages/database/src/public-token-tenant';
const token = {
  'packages/domain-x/package.json': '{"exports":{"./leave":"./src/leave.ts"}}',
  [TOKENS]: 'export async function resolveSponsorOptOutTenant(h: string) { return null; }\n',
  [HASH]:
    "import { createHash } from 'node:crypto';\nexport const hash = (v: string) => createHash('sha256').update(v).digest('hex');\n",
  'packages/domain-x/src/effect.ts': 'export async function runEffect() {}\n',
  [CORE]: `import { runEffect } from './effect';
import { hash } from './hash';
import { resolveSponsorOptOutTenant } from '../../database/src/public-token-tenant';
export async function leave(value: string) {
  const digest = hash(value);
  const resolved = await resolveSponsorOptOutTenant(digest);
  if (!resolved) return false;
  await runEffect();
  return true;
}
`,
  [ROUTE]: `import { leave } from '@interdomestik/domain-x/leave';
import { NextResponse } from 'next/server';
import { z } from 'zod';
const schema = z.object({ token: z.string().max(9) });
function reply(ok: boolean, status: number) { return NextResponse.json({ ok }, { status }); }
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply(false, 400);
  const ok = await leave(parsed.data.token);
  return reply(ok, ok ? 200 : 400);
}
`,
  [TEST]: testOf(
    `${status(400)}\n  expect(resolveSponsorOptOutTenant).toHaveBeenCalledOnce();`,
    `import { resolveSponsorOptOutTenant } from '${DATABASE}';
vi.mock('${DATABASE}', async load => {
  const actual = await load();
  return { ...actual, resolveSponsorOptOutTenant: vi.fn(actual.resolveSponsorOptOutTenant) };
});`
  ).replace("vi.mock('./_core'", "vi.mock('../../../../../../packages/domain-x/src/effect'"),
};
planted('token behind a core', { authentication: 'token' }, token, [
  [
    'a hash that does more',
    HASH,
    'export const hash = (v: string) =>',
    "import { runEffect } from './effect';\nexport const hash = (v: string) => (runEffect(), v) &&",
    /call before the authenticator: hash/u,
  ],
  [
    'work inside the arguments of the authenticator',
    CORE,
    'resolveSponsorOptOutTenant(digest)',
    'resolveSponsorOptOutTenant(await record(digest))',
    /call before the authenticator: record/u,
  ],
  [
    'an async helper before the token',
    HASH,
    '(v: string) =>',
    'async (v: string) =>',
    /call before the authenticator: hash/u,
  ],
  [
    'a helper of the route that does more',
    ROUTE,
    'return NextResponse.json({ ok }',
    'record(ok); return NextResponse.json({ ok }',
    /call before the authenticator: reply/u,
  ],
  [
    'a schema that runs code',
    ROUTE,
    '.max(9)',
    '.transform(v => record(v))',
    /call before the authenticator: schema\.safeParse/u,
  ],
  [
    'a look-alike of zod',
    ROUTE,
    "from 'zod'",
    "from './zod'",
    /call before the authenticator: schema\.safeParse/u,
  ],
  [
    'an unknown call in the route',
    ROUTE,
    '  const parsed',
    '  await record(request);\n  const parsed',
    /call before the authenticator: record/u,
  ],
  [
    'work in a failure handler',
    ROUTE,
    '() => null',
    '() => record()',
    /call before the authenticator: request\.json/u,
  ],
  [
    'a local look-alike of the authenticator',
    CORE,
    "import { resolveSponsorOptOutTenant } from '../../database/src/public-token-tenant';",
    'const resolveSponsorOptOutTenant = async (h: string) => h;',
    /authenticator not called/u,
  ],
  ['a removed denial', CORE, '  if (!resolved) return false;\n', '', /no denial return/u],
  [
    'a test that replaces the authenticator',
    TEST,
    'vi.fn(actual.resolveSponsorOptOutTenant)',
    'vi.fn()',
    /replaces the authenticator/u,
  ],
  [
    'a 400 without proof that the token was checked',
    TEST,
    '  expect(resolveSponsorOptOutTenant).toHaveBeenCalledOnce();\n',
    '',
    /no 401\/403\/404/u,
  ],
  [
    'a 400 where the token was not checked',
    TEST,
    'expect(resolveSponsorOptOutTenant).toHaveBeenCalledOnce()',
    'expect(resolveSponsorOptOutTenant).not.toHaveBeenCalled()',
    /no 401\/403\/404/u,
  ],
]);

const PACK = 'apps/web/src/features/share-pack/share-pack.service.ts';
planted(
  'token service handed to the core',
  { authentication: 'token' },
  {
    [PACK]:
      'export async function getSharePack(v: object) { return null; }\nexport async function runEffect() {}\n',
    [`${D}/share.ts`]: `export async function share(params: any) {
  const { token, services } = params;
  const pack = await services.getSharePack({ token });
  if (!pack) return { ok: false };
  await services.runEffect();
  return { ok: true };
}
`,
    [ROUTE]: `import { getSharePack, runEffect } from '@/features/share-pack/share-pack.service';
import { share } from './share';
const services = { getSharePack, runEffect };
export async function POST(request: Request) {
  const { searchParams } = new URL(request.url);
  const result = await share({ token: searchParams.get('token'), services });
  return Response.json(result, { status: result.ok ? 200 : 404 });
}
`,
    [TEST]: testOf(status(404)).replace(
      "vi.mock('./_core', () => ({ runEffect: effect }));",
      "vi.mock('@/features/share-pack/share-pack.service', async load => ({ ...(await load()), runEffect: effect }));"
    ),
  },
  [
    [
      'a service that the route does not import',
      ROUTE,
      "import { getSharePack, runEffect } from '@/features/share-pack/share-pack.service';",
      "import { runEffect } from '@/features/share-pack/share-pack.service';\nconst getSharePack = async () => ({});",
      /authenticator not called/u,
    ],
    [
      'an effect before the token',
      `${D}/share.ts`,
      '  const pack =',
      '  await services.runEffect();\n  const pack =',
      /call before the authenticator: services\.runEffect/u,
    ],
    [
      'a removed denial',
      `${D}/share.ts`,
      '  if (!pack) return { ok: false };\n',
      '',
      /no denial return/u,
    ],
  ]
);

test('CHK-26: a closed-410 test that only runs a helper does not prove the status', t => {
  const files = {
    [ROUTE]:
      'export function POST(_r: Request) {\n  return new Response(null, { status: 410 });\n}\n',
    [TEST]: testOf('  await expectClosed(POST);'),
  };
  const extra = { authentication: 'closed-410' };
  assert.deepEqual(problems(t, extra, files), ['denied test does not call that method']);
  assert.deepEqual(problems(t, extra, { ...files, [TEST]: testOf(status(410)) }), []);
});
