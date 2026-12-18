import assert from 'node:assert/strict';
import test from 'node:test';
import { C1_ADMISSIONS } from './tenant-guard/c1-admissions.mjs';
import { CONTRACTS } from './tenant-guard/contracts.mjs';
import { LIFETIME_RUNNERS } from './tenant-guard/lifetime-runners.mjs';
import { createModuleGraph } from './tenant-guard/modules.mjs';
import { PRIVILEGED } from './tenant-guard/privileged.mjs';
import { evaluate, sha256 } from './tenant-guard/rules.mjs';
import {
  KERNEL,
  PACKAGES,
  assertRefused,
  file,
  pinsOf,
  run,
} from './tenant-guard-test-support.mjs';

// W3d-G (WP-19 design r2 §8.1): the W3d document successors, the unchanged grant runners in their
// W3d files and the collision-only compatibility operation.

const DOCUMENTS = 'apps/web/src/app/api/documents';
const CORE = `${DOCUMENTS}/_core.ts`;
const DELIVERY = `${DOCUMENTS}/document-delivery.ts`;
const AUDIT = 'packages/database/src/case-grant-document-audit.ts';
const COLLISION = `${AUDIT}#hasDocumentIdCollision`;
const byId = new Map(C1_ADMISSIONS.map(admission => [admission.id, admission]));
const PAIRS = [
  ['documents-pilot-agent-denial-2026-12', 'documents-w3d-typed-delivery-2026-12'],
  ['tx-lifetime-pilot-agent-denial-2026-12', 'tx-lifetime-w3d-typed-delivery-2026-12'],
];

// Declarations W3d removed; a successor may stop naming them.
const RETIRED = new Set(['hasScopedClaimDocumentAccess', 'DOCUMENT_NOT_FOUND']);

test('W3d successors keep each predecessor and only rebind, add and name W3d postimages', () => {
  for (const [baseId, nextId] of PAIRS) {
    const [base, next] = [byId.get(baseId), byId.get(nextId)];
    assert.ok(base && next, `${baseId} and ${nextId} are both active admissions`);
    assert.deepEqual(next.sinkEdges.slice(0, base.sinkEdges.length), base.sinkEdges);
    const files = next.files.map(entry => entry.file);
    assert.equal(new Set(files).size, files.length);
    for (const entry of base.files) {
      const rebound = next.files.find(item => item.file === entry.file);
      assert.ok(rebound, `${nextId} keeps ${entry.file}`);
      for (const unit of entry.units.filter(name => !RETIRED.has(name)))
        assert.ok(rebound.units.includes(unit), `${nextId} keeps ${entry.file}#${unit}`);
    }
    assert.ok(next.files.some((entry, index) => entry.sha256 !== base.files[index]?.sha256));
  }
  const lifetime = byId.get('tx-lifetime-w3d-typed-delivery-2026-12');
  const added = lifetime.files.slice(byId.get(PAIRS[1][0]).files.length).map(({ file }) => file);
  assert.deepEqual(added, [
    DELIVERY,
    `${DOCUMENTS}/document-role.ts`,
    'apps/web/src/lib/storage/document-ref.ts',
    `${DOCUMENTS}/document-access-model.ts`,
    `${DOCUMENTS}/storage-service.server.ts`,
    AUDIT,
  ]);
  // The documents successor names no new unit or edge; the lifetime successor carries them.
  const documents = byId.get('documents-w3d-typed-delivery-2026-12');
  assert.deepEqual(documents.sinkEdges, byId.get(PAIRS[0][0]).sinkEdges);
});

test('each GET carries its reviewed contract and one exact W3d successor with one client use', () => {
  for (const route of ['[id]/route.ts', '[id]/download/route.ts']) {
    const entries = CONTRACTS.filter(e => e.file === `${DOCUMENTS}/${route}` && e.unit === 'GET');
    assert.equal(entries.length, 2, route);
    assert.notEqual(entries[0].sha256, entries[1].sha256);
    assert.deepEqual(entries[0].kinds, { 'value:db': 2 });
    assert.deepEqual(entries[1].kinds, { 'value:db': 1 });
  }
});

test('the grant runners are admitted in their W3d files with the reviewed callback shape', () => {
  for (const unit of ['withGrantReadContext', 'withDocumentReadContext']) {
    const entries = LIFETIME_RUNNERS.filter(entry => entry.unit === unit);
    assert.ok(entries.length >= 2, unit);
    const shapes = new Set(
      entries.map(({ file, callback, lends }) => `${file}|${callback}|${lends}`)
    );
    assert.equal(shapes.size, 1, `${unit} keeps one file, callback and lending shape`);
    assert.equal(new Set(entries.map(entry => entry.sha256)).size, entries.length);
  }
});

const collisionModule = [
  "import { dbAdmin } from './db';",
  'export async function hasDocumentIdCollision(reader: unknown, source: string, id: string) {',
  '  const [row] = await dbAdmin.execute({ reader, source, id });',
  '  return row === true;',
  '}',
].join('\n');
const collisionKernel = {
  [AUDIT]: collisionModule,
  'packages/database/src/index.ts': `${KERNEL['packages/database/src/index.ts']}\nexport { hasDocumentIdCollision } from './case-grant-document-audit';\n`,
};
const collisionCaller = (path, body) => ({
  ...collisionKernel,
  [path]: ["import { hasDocumentIdCollision } from '@interdomestik/database';", ...body].join('\n'),
});
const collisionProblems = result =>
  result.violations.filter(violation => violation.detail.includes('hasDocumentIdCollision'));

test('the collision-only check is a fixed call from the document core alone', () => {
  assert.deepEqual(PRIVILEGED.get(COLLISION), {
    form: 'call',
    callers: [CORE],
    reexports: ['packages/database/src/index.ts'],
  });
  const direct =
    'export const unique = (a: unknown) => hasDocumentIdCollision(a, "documents", "d1");';
  assert.deepEqual(collisionProblems(run(collisionCaller(CORE, [direct]))), []);
  for (const path of [DELIVERY, 'apps/web/src/attack.ts', `${DOCUMENTS}/[id]/route.ts`]) {
    assertRefused(
      run(collisionCaller(path, [direct])),
      'R-a',
      /hasDocumentIdCollision is not available to this file/u
    );
  }
  assertRefused(
    run(collisionCaller(CORE, ['export const oracle = hasDocumentIdCollision;'])),
    'R-a',
    /hasDocumentIdCollision used as value; only a direct call is allowed/u
  );
  assertRefused(
    run({
      ...collisionKernel,
      'packages/database/src/barrel.ts': `export { hasDocumentIdCollision } from './case-grant-document-audit';\n`,
    }),
    'R-a',
    /re-export of packages\/database\/src\/case-grant-document-audit.ts#hasDocumentIdCollision/u
  );
});

// Bounded fixture: the unchanged core is a legacy tenant sink; the changed delivery hands it a
// tenant only through the named unit and edge of the complete, byte-identical W3d bundle.
const LEGACY_CORE = [
  "import { readForTenant } from '../../../legacy';",
  'export function authorizeDocumentDelivery(tenantId: string) { return readForTenant(tenantId); }',
].join('\n');
const HANDED = /changed caller hands a tenant to unchanged legacy .*#authorizeDocumentDelivery/u;

function runAdmitted(changes, admissions) {
  const trusted = new Map(Object.entries({ ...KERNEL, [CORE]: LEGACY_CORE }));
  const sources = new Map(trusted);
  for (const [path, text] of Object.entries(changes)) {
    if (text === null) sources.delete(path);
    else sources.set(path, text);
  }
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
    admissions,
  });
}

test('the W3d bundle admits its named delivery edge only while complete and byte-identical', () => {
  const [documents, lifetime] = PAIRS.map(([, id]) => byId.get(id));
  const changes = Object.fromEntries(
    [...documents.files, ...lifetime.files].map(({ file: path }) => [path, 'export {};\n'])
  );
  Object.assign(changes, {
    [CORE]: LEGACY_CORE,
    [DELIVERY]: [
      "import { authorizeDocumentDelivery } from './_core';",
      'export function deliverDocument(tenantId: string) { return authorizeDocumentDelivery(tenantId); }',
    ].join('\n'),
  });
  const fixture = (admission, versions = changes) => ({
    ...admission,
    files: admission.files.map(entry => ({ ...entry, sha256: sha256(versions[entry.file]) })),
  });
  const [readFixture, lifetimeFixture] = [documents, lifetime].map(admission => fixture(admission));
  const accepted = runAdmitted(changes, [readFixture, lifetimeFixture]);
  assert.deepEqual(accepted.violations, []);
  assert.equal(accepted.telemetry.c1Admissions, 2);

  // Altered neighbouring source and a partial bundle each deactivate the whole successor.
  for (const { file: path } of lifetimeFixture.files) {
    for (const text of [null, `${changes[path]}\n// drift`]) {
      const refused = runAdmitted({ ...changes, [path]: text }, [lifetimeFixture]);
      assert.equal(
        refused.telemetry.c1Admissions,
        0,
        `${text === null ? 'absent' : 'drifted'} ${path}`
      );
    }
  }
  const drifted = { ...changes, [DELIVERY]: `${changes[DELIVERY]}\n// drift` };
  assertRefused(runAdmitted(drifted, [lifetimeFixture]), 'C1', HANDED);

  // A missing unit, a missing edge or a nested namesake admits nothing.
  const without = (admission, edit) => ({ ...admission, ...edit(admission) });
  const noUnit = without(lifetimeFixture, ({ files }) => ({
    files: files.map(entry => (entry.file === DELIVERY ? { ...entry, units: [] } : entry)),
  }));
  const noEdge = without(lifetimeFixture, ({ sinkEdges }) => ({
    sinkEdges: sinkEdges.filter(edge => edge.file !== DELIVERY),
  }));
  for (const admission of [noUnit, noEdge])
    assertRefused(runAdmitted(changes, [admission]), 'C1', HANDED);
  const nested = {
    ...changes,
    [DELIVERY]: [
      "import { authorizeDocumentDelivery } from './_core';",
      'export function outer(tenantId: string) {',
      '  function deliverDocument() { return authorizeDocumentDelivery(tenantId); }',
      '  return deliverDocument();',
      '}',
    ].join('\n'),
  };
  const nestedRun = runAdmitted(nested, [fixture(lifetime, nested)]);
  assert.equal(nestedRun.telemetry.c1Admissions, 1);
  assertRefused(nestedRun, 'C1', HANDED);
});
