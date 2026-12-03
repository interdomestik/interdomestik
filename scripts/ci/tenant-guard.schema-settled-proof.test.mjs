import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  ADMISSION_FLOOR,
  FLOOR_PINS,
  KERNEL_ANCHOR,
  LEGACY_PINS,
} from './tenant-guard/manifest.mjs';
import { byCodeUnit } from './tenant-guard/rules-digest.mjs';
import { kernelAnchorPins, proveSchemaAdmission } from './tenant-guard/rules-schema-admission.mjs';
import { comparePublicExports, forwardInventory } from './tenant-guard/rules-schema-public.mjs';
import { kernelWalk } from './tenant-guard/rules-trust.mjs';
import { INBOUND_TRANSITION } from './tenant-guard/schema-rate-book-transition.mjs';
import { SETTLED_IMAGE } from './tenant-guard/settled-schema-image.mjs';
import { gitAncestor, gitIdentity, readSchemaTree } from './tenant-guard/sources.mjs';
import {
  BARREL,
  edit,
  HISTORICAL_RESOLVER_RECORD,
  INBOUND,
  SCHEMA,
} from './tenant-guard/tests/path-c-test-support.mjs';

const ROOT = new URL('../../', import.meta.url);
const anchor = readSchemaTree(ROOT, KERNEL_ANCHOR, 'anchor');
const floor = readSchemaTree(ROOT, ADMISSION_FLOOR, 'floor');
const appender = 'settled-extra';
const extraFile = `${SCHEMA}/${appender}.ts`;
const extraExport = `export * from './${appender}';\n`;
const ordinaryTable =
  "import { pgTable, text } from 'drizzle-orm/pg-core';\n" +
  "export const settledExtra = pgTable('settled_extra', { id: text('id').primaryKey() }).enableRLS();\n";
const barrel = anchor.sources.get(BARREL);
const append = (text = ordinaryTable, line = extraExport) =>
  edit(anchor, [
    [BARREL, barrel + line],
    [extraFile, text],
  ]);
const prior = append();

function proof(
  base,
  candidate,
  { start = anchor, baseline = floor, record = SETTLED_IMAGE, pins = LEGACY_PINS } = {}
) {
  return proveSchemaAdmission(
    { anchor: start, floor: baseline, base, candidate },
    pins,
    candidate.graph,
    candidate.sources,
    HISTORICAL_RESOLVER_RECORD,
    { settledRecord: record }
  );
}

function refuses(result, reason) {
  assert.deepEqual(result, { version: 2, ok: false, reason });
}

test('N0 both historical A* comparisons and settled A* as its own base pass', () => {
  const parent = readSchemaTree(ROOT, gitIdentity(ROOT, `${KERNEL_ANCHOR.commit}^1`), 'parent');
  for (const result of [
    proof(parent, anchor, { start: floor, pins: FLOOR_PINS }),
    proof(anchor, anchor, { start: floor, pins: FLOOR_PINS }),
    proof(anchor, anchor),
  ]) {
    assert.deepEqual(result, {
      version: 2,
      ok: true,
      reason: 'anchor and protected base verified',
      storageReceiptBase: true,
      storageReceiptCandidate: true,
    });
  }
});

const lines = barrel.split(/(?<=\n)/u);
for (const [label, text, add] of [
  ['prepend', extraExport + barrel, true],
  ['insertion', lines[0] + extraExport + lines.slice(1).join(''), true],
  ['reorder', lines[1] + lines[0] + lines.slice(2).join(''), false],
  ['inbound export removal', lines.slice(0, -1).join(''), false],
]) {
  test(`N3 rejects barrel ${label}`, () => {
    const candidate = edit(anchor, [[BARREL, text], ...(add ? [[extraFile, ordinaryTable]] : [])]);
    refuses(proof(anchor, candidate), 'candidate: barrel is not a byte-identical prefix');
  });
}

for (const [label, text] of [
  ['edit', anchor.sources.get(INBOUND) + ' '],
  ['deletion', null],
]) {
  test(`N4 rejects inbound module ${label}`, () => {
    refuses(
      proof(anchor, edit(anchor, [[INBOUND, text]])),
      `candidate: changed kernel module ${INBOUND}`
    );
  });
}

for (const file of [
  `${SCHEMA}/exchange-rates.ts`,
  `${SCHEMA}/exchange-rate-checks.ts`,
  'packages/database/src/tenant.ts',
  'packages/database/src/db.ts',
]) {
  test(`N5 rejects retained drift in both roles for ${file}`, () => {
    const changed = edit(prior, [[file, prior.sources.get(file) + ' ']]);
    refuses(proof(prior, changed), `candidate: changed kernel module ${file}`);
    refuses(proof(changed, changed), `base: changed kernel module ${file}`);
  });
}

test('N5 a prior append becomes retained for the next candidate', () => {
  const changed = edit(prior, [[extraFile, ordinaryTable + ' ']]);
  refuses(proof(prior, changed), `candidate: changed kernel module ${extraFile}`);
});

test('N6 rejects duplicate, preexisting and unsupported appended targets', () => {
  const reused = `${SCHEMA}/exchange-rates.ts`;
  refuses(
    proof(anchor, append(ordinaryTable, "export * from './exchange-rates';\n")),
    `candidate: new module already present ${reused}`
  );
  refuses(
    proof(anchor, append(ordinaryTable, extraExport.repeat(2))),
    `candidate: new module already present ${extraFile}`
  );
  const tracked = edit(anchor, [[extraFile, ordinaryTable]]);
  refuses(proof(tracked, prior), `candidate: new module already present ${extraFile}`);
  refuses(
    proof(anchor, append(ordinaryTable, "export { settledExtra } from './settled-extra';\n")),
    'candidate: unsupported appended barrel export'
  );
});

test('N6 rejects forbidden builder syntax in an ordinary append', () => {
  refuses(
    proof(anchor, append(ordinaryTable + "require('drizzle-orm/pg-core');\n")),
    `candidate: forbidden builder loader ${extraFile}`
  );
});

test('N8 an edited inbound anchor with matching replacement pins stays historical', () => {
  const edited = edit(anchor, [[INBOUND, anchor.sources.get(INBOUND) + ' ']]);
  const options = { start: edited, pins: kernelAnchorPins(edited), record: null };
  refuses(proof(anchor, prior, options), `base: changed kernel module ${INBOUND}`);
  refuses(
    proof(edited, edit(prior, [[INBOUND, edited.sources.get(INBOUND)]]), options),
    'base: partial or changed inbound schema image'
  );
});

test('N9 an exact inbound base or candidate cannot settle the historical anchor', () => {
  const options = { start: floor, pins: FLOOR_PINS, record: null };
  assert.equal(proof(anchor, anchor, options).ok, true);
  refuses(proof(anchor, prior, options), 'candidate: partial or changed inbound schema image');
  refuses(proof(prior, prior, options), 'base: partial or changed inbound schema image');
});

const checks = `${SCHEMA}/exchange-rate-checks.ts`;
const binding = 'exchangeRateCheckWindows';
const forward = 'packages/database/src/settled-rate-forward.ts';
const peer = 'packages/database/src/settled-rate-peer.ts';
const direct = `export { ${binding} } from './schema/exchange-rate-checks';\n`;
const legacyPaths = tree =>
  new Set([...FLOOR_PINS.keys()].flatMap(key => [...kernelWalk(tree.graph, key).seen]));
for (const [label, base] of [
  ['A*', anchor],
  ['A* plus an append', prior],
]) {
  test(`N11 checks the historical direct forwarder and collision after ${label}`, () => {
    const candidate = edit(base, [
      [forward, direct + "export * from './settled-rate-peer';\n"],
      [peer, `export const ${binding} = 1;\n`],
    ]);
    const collision = `public export collision ${forward}#${binding}`;
    refuses(proof(base, candidate), `candidate: ${collision}`);
    refuses(proof(candidate, candidate), `base: ${collision}`);

    const clean = edit(base, [[forward, direct]]);
    const beforeInventory = forwardInventory(floor, 'floor');
    const afterInventory = forwardInventory(clean, 'candidate');
    const comparison = types =>
      comparePublicExports(floor, clean, beforeInventory, afterInventory, {
        types,
        tableBindings: new Set([`${checks}#${binding}`]),
        anchorModules: legacyPaths(floor),
      });
    const retained = comparison(new Map([[checks, new Set()]]));
    assert.equal(retained.reason, undefined);
    assert.ok(retained.affected.has(forward));
    const omitted = comparison(new Map());
    assert.equal(omitted.reason, undefined);
    assert.equal(omitted.affected.has(forward), false);
  });
}

test('N12 destructuring without an append is refused on each side', () => {
  const file = 'apps/web/src/lib/settled-destructuring.ts';
  const bad = edit(anchor, [
    [
      file,
      "import * as schema from '@interdomestik/database/schema';\n" +
        'export const { claimInboundDocuments } = schema;\n',
    ],
  ]);
  refuses(proof(anchor, bad), `candidate: schema destructuring export ${file}`);
  refuses(proof(bad, bad), `base: schema destructuring export ${file}`);
});

const parsed = JSON.parse(SETTLED_IMAGE);
const { admitted } = parsed;
const overlap = `${SCHEMA}/exchange-rates.ts`;
const withPaths = paths => JSON.stringify({ ...parsed, admitted: paths });
for (const [label, record] of [
  ['missing', null],
  ['empty', ' '],
  ['unparseable', '{'],
  ['valid but empty', '{}'],
  ['wrong keys', JSON.stringify({ ...parsed, extra: true })],
  [
    'malformed anchor identity',
    JSON.stringify({ ...parsed, anchor: { ...parsed.anchor, commit: 'x' } }),
  ],
  [
    'wrong floor tree',
    JSON.stringify({ ...parsed, floor: { ...parsed.floor, tree: 'a'.repeat(40) } }),
  ],
  ['empty admitted list', withPaths([])],
  ['malformed path', withPaths(['../exchange-rates.ts', ...admitted.slice(1)])],
  ['unsorted', withPaths([...admitted].reverse())],
  ['duplicate', withPaths([admitted[0], ...admitted])],
  ['omission', withPaths(admitted.slice(1))],
  ['overlap', withPaths([...admitted, overlap].sort(byCodeUnit))],
  ['equal-cardinality substitution', withPaths([...admitted.slice(1), overlap].sort(byCodeUnit))],
]) {
  test(`N13 rejects a ${label} settled record and ignores it on the historical path`, () => {
    refuses(proof(anchor, prior, { record }), 'anchor: invalid settled image record');
    assert.equal(proof(anchor, anchor, { start: floor, pins: FLOOR_PINS, record }).ok, true);
  });
}

test('N13 exact inbound anchor requires a usable floor with the reviewed digest', () => {
  refuses(proof(anchor, prior, { baseline: null }), 'missing floor input');
  const file = 'packages/database/src/db.ts';
  const changed = edit(floor, [[file, floor.sources.get(file) + ' ']]);
  refuses(proof(anchor, prior, { baseline: changed }), 'floor: v2 kernel digest mismatch');
});

test('N14 a change to the exact query pin refuses without a schema append', () => {
  const file = 'apps/web/src/lib/safe-action.shape.ts';
  for (const base of [anchor, prior]) {
    const changed = edit(base, [[file, base.sources.get(file) + ' ']]);
    refuses(proof(base, changed), `candidate: unproven dynamic schema consumer ${file}`);
    refuses(proof(changed, changed), `base: unproven dynamic schema consumer ${file}`);
  }
});

test('N15 the authenticated floor, anchor and workflow bind the exact partition', () => {
  assert.deepEqual(parsed.anchor, KERNEL_ANCHOR);
  assert.deepEqual(parsed.floor, ADMISSION_FLOOR);
  assert.deepEqual(gitIdentity(ROOT, KERNEL_ANCHOR.commit), KERNEL_ANCHOR);
  assert.deepEqual(gitIdentity(ROOT, ADMISSION_FLOOR.commit), ADMISSION_FLOOR);
  assert.ok(gitAncestor(ROOT, ADMISSION_FLOOR.commit, KERNEL_ANCHOR.commit));
  assert.deepEqual(kernelAnchorPins(anchor), LEGACY_PINS);
  assert.deepEqual(kernelAnchorPins(floor), FLOOR_PINS);
  assert.deepEqual(Object.fromEntries(LEGACY_PINS), JSON.parse(INBOUND_TRANSITION).entries);
  const old = legacyPaths(floor);
  const current = legacyPaths(anchor);
  assert.equal(old.size, 56);
  assert.equal(current.size, 70);
  assert.deepEqual(
    [...old].filter(file => !current.has(file)),
    []
  );
  assert.deepEqual([...current].filter(file => !old.has(file)).sort(byCodeUnit), admitted);
  for (const file of [
    'packages/database/src/db.ts',
    'apps/web/src/lib/safe-action.owner-keys.ts',
    `${SCHEMA}/sponsors.ts`,
  ]) {
    assert.ok(floor.sources.has(file), file);
    assert.equal(floor.sources.get(file), anchor.sources.get(file), file);
  }
  const workflow = readFileSync(
    new URL('.github/workflows/tenant-guard-s2-required.yml', ROOT),
    'utf8'
  );
  for (const [key, value] of Object.entries(KERNEL_ANCHOR))
    assert.deepEqual(
      workflow.match(new RegExp(`^ +anchor_${key}=.*$`, 'gmu'))?.map(line => line.trim()),
      [`anchor_${key}='${value}'`]
    );
});
