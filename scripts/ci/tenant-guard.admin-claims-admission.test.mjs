import assert from 'node:assert/strict';
import test from 'node:test';
import { C1_ADMISSIONS } from './tenant-guard/c1-admissions.mjs';
import { createModuleGraph } from './tenant-guard/modules.mjs';
import { evaluate, sha256 } from './tenant-guard/rules.mjs';
import { KERNEL, PACKAGES, assertRefused, pinsOf } from './tenant-guard-test-support.mjs';

// The two admin claims admissions: the Ops Center read failure (two units, three sink edges) and
// the page links of the case list (one unit, two sink edges). The planted cases run their own
// units and edges on small sources at the real paths, bound to their own bytes.

const CLAIMS = 'apps/web/src/features/admin/claims';
const LIST = `${CLAIMS}/components/AdminClaimsV2Page.tsx`;
const PAGE = `${CLAIMS}/components/ops/OpsCenterPage.tsx`;
const LOADER = `${CLAIMS}/server/getAdminClaimsV2.ts`;
const DATA = `${CLAIMS}/server/getOpsCenterData.ts`;
const STATS = `${CLAIMS}/server/getAdminClaimStats.ts`;
const POOL = `${CLAIMS}/server/loadOpsCenterPool.ts`;
const EXPECTED = {
  'ops-center-read-failure-2026-12': {
    files: [
      {
        file: PAGE,
        sha256: '76dc5383c67a05426edab6779eb979caf85f4db96620ec2425e970fdd3d5b914',
        units: ['OpsCenterPage'],
      },
      {
        file: DATA,
        sha256: '795cae616fd3f5b31cc60e6d1b77f5ecd1b6f1efe7ef6627ff605faf4bd1f1a7',
        units: ['getOpsCenterData'],
      },
    ],
    sinkEdges: [
      { file: DATA, unit: 'getOpsCenterData', sink: `${POOL}#loadOpsCenterPool` },
      { file: DATA, unit: 'getOpsCenterData', sink: `${STATS}#getAdminClaimStats` },
      { file: PAGE, unit: 'OpsCenterPage', sink: `${DATA}#getOpsCenterData` },
    ],
  },
  'admin-case-pages-2026-12': {
    files: [
      {
        file: LIST,
        sha256: '008efb83aca607e90faf52842c1f03a06294bb84754f41e17fbe44099aecc5db',
        units: ['AdminClaimsV2Page'],
      },
    ],
    sinkEdges: [
      { file: LIST, unit: 'AdminClaimsV2Page', sink: `${LOADER}#getAdminClaimsV2` },
      { file: LIST, unit: 'AdminClaimsV2Page', sink: `${PAGE}#OpsCenterPage` },
    ],
  },
};
const admissions = C1_ADMISSIONS.filter(entry => entry.id in EXPECTED);
const EDGES = admissions.flatMap(entry => entry.sinkEdges);

test('both admissions hold exactly the approved files, units and sink edges', () => {
  const held = admissions.map(({ id, files, sinkEdges }) => [id, { files, sinkEdges }]);
  assert.deepEqual(Object.fromEntries(held), EXPECTED);
  assert.equal(held.length, 2);
});

const reader = (name, body) =>
  [
    "import { withTenantContext } from '@interdomestik/database';",
    `export async function ${name}(context: { tenantId: string }) {`,
    `  ${body}`,
    '}',
  ].join('\n');
const OPEN = 'withTenantContext({ tenantId: context.tenantId }, tx => tx.select())';
const loader = body =>
  [
    "import { getAdminClaimStats } from './getAdminClaimStats';",
    "import { loadOpsCenterPool } from './loadOpsCenterPool';",
    'export async function getOpsCenterData(context: { tenantId: string }) {',
    `  ${body}`,
    '}',
  ].join('\n');
const page = body =>
  [
    "import { ensureTenantId } from '@/tenant-id';",
    "import { getOpsCenterData } from '../../server/getOpsCenterData';",
    body,
  ].join('\n');
const list = body =>
  [
    "import { ensureTenantId } from '@/tenant-id';",
    "import { getAdminClaimsV2 } from '../server/getAdminClaimsV2';",
    "import OpsCenterPage from './ops/OpsCenterPage';",
    body,
  ].join('\n');
const READ_PAGE = 'await getOpsCenterData({ tenantId: ensureTenantId(session) })';
const READ_LIST = 'await getAdminClaimsV2({ tenantId: ensureTenantId(session) })';

const BASE = {
  ...KERNEL,
  [POOL]: reader('loadOpsCenterPool', `return ${OPEN};`),
  [STATS]: reader('getAdminClaimStats', `return ${OPEN};`),
  [LOADER]: reader('getAdminClaimsV2', `return ${OPEN};`),
  [DATA]: loader('return [await loadOpsCenterPool(context), await getAdminClaimStats(context)];'),
  [PAGE]: page(
    `export default async function OpsCenterPage(session: any) { return ${READ_PAGE}; }`
  ),
  [LIST]: list(
    `export default async function AdminClaimsV2Page(session: any) { if (session.ops) return <OpsCenterPage {...session} />; return ${READ_LIST}; }`
  ),
};
const OPS_REVIEWED = {
  [DATA]: loader(
    "try { const pool = await loadOpsCenterPool(context); return { kind: 'ok', pool, stats: await getAdminClaimStats(context) }; } catch { return { kind: 'error' }; }"
  ),
  [PAGE]: page(
    `export default async function OpsCenterPage(session: any) { return { data: ${READ_PAGE} }; }`
  ),
};
const LIST_REVIEWED = {
  [LIST]: list(
    `export default async function AdminClaimsV2Page(session: any) { if (session.ops) return <OpsCenterPage {...session} />; return { data: ${READ_LIST} }; }`
  ),
};
const REVIEWED = { ...OPS_REVIEWED, ...LIST_REVIEWED };

/** The real admissions on the reviewed sources; `bound` names other bytes as the reviewed ones. */
function judge(changes = REVIEWED, bound = REVIEWED, dropped = null) {
  const trusted = new Map(Object.entries(BASE));
  const sources = new Map(Object.entries({ ...BASE, ...changes }));
  const graph = createModuleGraph({
    sources,
    packages: PACKAGES,
    appAliases: [['@/', 'apps/web/src/']],
  });
  return evaluate({
    sources,
    trusted,
    graph,
    contracts: [],
    legacyPins: pinsOf(trusted),
    admissions: admissions.map(entry => ({
      ...entry,
      files: entry.files.map(item => ({ ...item, sha256: sha256(bound[item.file]) })),
      sinkEdges: entry.sinkEdges.filter(edge => edge !== dropped),
    })),
  });
}
const refusedUnits = result =>
  [...new Set(result.violations.map(entry => entry.unit))].toSorted((a, b) => a.localeCompare(b));

test('the reviewed units pass, together and each change alone', () => {
  for (const [changes, active] of [
    [REVIEWED, 2],
    [OPS_REVIEWED, 1],
    [LIST_REVIEWED, 1],
    [{}, 0],
  ]) {
    const result = judge(changes);
    assert.deepEqual(result.violations, []);
    assert.equal(result.telemetry.c1Admissions, active);
  }
});

test('without the reviewed bytes the changed callers are refused', () => {
  const result = judge(REVIEWED, BASE);
  assert.equal(result.telemetry.c1Admissions, 0);
  assert.deepEqual(refusedUnits(result), ['AdminClaimsV2Page', 'getOpsCenterData']);
});

test('a changed unit that opens the tenant transaction itself stays refused', () => {
  for (const [file, unit] of [
    [STATS, 'getAdminClaimStats'],
    [LOADER, 'getAdminClaimsV2'],
  ]) {
    const changed = { ...REVIEWED, [file]: reader(unit, `return await ${OPEN};`) };
    assertRefused(judge(changed), 'C1', /withTenantContext in a changed unit/u);
  }
});

test('one later byte in an admitted file refuses its change again, and only that one', () => {
  for (const [file, sink] of [
    [PAGE, /unchanged legacy .*#loadOpsCenterPool/u],
    [DATA, /unchanged legacy .*#loadOpsCenterPool/u],
    [LIST, /unchanged legacy .*#getAdminClaimsV2/u],
  ]) {
    const result = judge({ ...REVIEWED, [file]: `${REVIEWED[file]}\n// later change\n` });
    assert.equal(result.telemetry.c1Admissions, 1, file);
    assertRefused(result, 'C1', sink);
  }
});

test('another unit in an admitted file is refused, even in reviewed bytes', () => {
  const planted = {
    [DATA]: [
      'exportPool',
      'export async function exportPool(context: { tenantId: string }) { return loadOpsCenterPool(context); }',
    ],
    [PAGE]: [
      'renderSecond',
      `export async function renderSecond(session: any) { return ${READ_PAGE}; }`,
    ],
    [LIST]: [
      'renderSecond',
      `export async function renderSecond(session: any) { return ${READ_LIST}; }`,
    ],
  };
  for (const [file, [unit, body]] of Object.entries(planted)) {
    const changed = { ...REVIEWED, [file]: `${REVIEWED[file]}\n${body}` };
    const result = judge(changed, changed);
    assert.equal(result.telemetry.c1Admissions, 2, file);
    assert.deepEqual(refusedUnits(result), [unit]);
  }
});

test('an admitted unit that reaches another tenant sink is refused', () => {
  const planted = {
    [DATA]: ['const pool =', 'await readForTenant(context.tenantId); const pool ='],
    [PAGE]: ['return { data:', 'await readForTenant(ensureTenantId(session)); return { data:'],
    [LIST]: ['return { data:', 'await readForTenant(ensureTenantId(session)); return { data:'],
  };
  for (const [file, [from, to]] of Object.entries(planted)) {
    const text = REVIEWED[file].replace(from, to);
    assert.notEqual(text, REVIEWED[file]);
    const changed = {
      ...REVIEWED,
      [file]: `import { readForTenant } from '@/legacy';\n${text}`,
    };
    const result = judge(changed, changed);
    assert.equal(result.telemetry.c1Admissions, 2, file);
    assert.equal(result.violations.length, 1, file);
    assertRefused(result, 'C1', /unchanged legacy apps\/web\/src\/legacy\.ts#readForTenant/u);
  }
});

test('each sink edge is needed: without it exactly its caller is refused', () => {
  assert.equal(EDGES.length, 5);
  for (const edge of EDGES) {
    const result = judge(REVIEWED, REVIEWED, edge);
    assert.ok(result.violations.some(entry => entry.detail.includes(edge.sink)));
    assert.deepEqual(refusedUnits(result), [edge.unit]);
  }
});
