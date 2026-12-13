import assert from 'node:assert/strict';
import test from 'node:test';

import { byCodeUnit } from './server-mutation/ast.mjs';
import { ids, registryOf, runCheck, tree } from './fixtures/server-mutation-check/harness.mjs';

test('CHK-04: every exported route method is a unit; a registered one with its denied test is compliant', t => {
  const R = 'apps/web/src/app/api/thing/route.ts';
  const root = tree(t, {
    [R]: 'async function handler() { return new Response(null, { status: 405 }); }\nexport async function POST() { return new Response(null); }\nexport const GET = handler;\nexport const { PUT, PATCH } = make();\nexport { handler as DELETE };\n',
    'apps/web/src/app/api/thing/route.test.ts':
      "import { POST } from './route';\nit('refuses', async () => { await POST(); });\n",
  });
  const route = title => ({
    id: 'thing',
    kind: 'route',
    module: R,
    method: 'POST',
    authentication: 'secret-header',
    effect: 'work',
    deniedTest: { path: 'apps/web/src/app/api/thing/route.test.ts', title },
    writes: true,
    closedBy: null,
    source: 'fixture',
  });
  const registry = registryOf([route('refuses')]);
  const approved = { root, registry };
  assert.ok(ids(runCheck('CHK-04', root, { registry })).includes(`${R}#POST`));
  const registered = runCheck('CHK-04', root, { registry, approved });
  assert.deepEqual(registered.units, { export: 0, route: 5 });
  assert.deepEqual(
    ids(registered)
      .map(id => id.split('#')[1])
      .sort(byCodeUnit),
    ['DELETE', 'GET', 'PATCH', 'PUT']
  );
  const missingTitle = ids(
    runCheck('CHK-04', root, { registry: registryOf([route('no such title')]), approved })
  );
  assert.ok(missingTitle.includes(`${R}#POST`));
});

test('CHK-04: a route at the app root is a route unit (Astra r9 B33)', t => {
  const R = 'apps/web/src/app/route.ts';
  const root = tree(t, { [R]: 'export async function POST() { return new Response(null); }\n' });
  const result = runCheck('CHK-04', root);
  assert.deepEqual(result.units, { export: 0, route: 1 });
  assert.deepEqual(ids(result), [`${R}#POST`]);
});
