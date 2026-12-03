// Tenant guard S2 pins, Git input validation, and reviewed historical replay fixtures.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import test from 'node:test';
import { tmp } from './db-access-required-git.mjs';
import { ADMISSION_FLOOR, FLOOR_PINS, KERNEL_ANCHOR, LEGACY } from './tenant-guard/manifest.mjs';
import {
  ACQ_TUPLE,
  CURRENT_TUPLE,
  PRE_CUTOVER_V2,
  WP_SUCCESSOR,
  recordFor,
} from './tenant-guard-schema-test-support.mjs';
import { kernelAnchorPins } from './tenant-guard/rules-schema-admission.mjs';
import { evaluate } from './tenant-guard/rules.mjs';
import { readSchemaTree, schemaTreeFromBlobs, trustedSources } from './tenant-guard/sources.mjs';
import { TRUSTED } from './tenant-guard/trusted.mjs';

const ROOT = new URL('../../', import.meta.url);
const SCHEMA = 'packages/database/src/schema';
const BARREL = `${SCHEMA}/index.ts`;
const WP_MODULE = `${SCHEMA}/exchange-rates.ts`;
const git = (args, { cwd = ROOT, input } = {}) =>
  execFileSync('/usr/bin/git', args, {
    cwd,
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: 16 * 1024 * 1024,
  });
const ref = commit => ({
  commit: git(['rev-parse', `${commit}^{commit}`]).trim(),
  tree: git(['rev-parse', `${commit}^{tree}`]).trim(),
});
const ACQ_OLD = ref('4488a6543');
const ACQ_NEW = ref('51739130e');
const WP_OLD = ref('faff03119');
const WP_NEW = ref('1b592d7eb');
const PRE_CUTOVER = ref('44033ca8c');
const pins = tuple => new Map([...LEGACY.keys()].map((key, index) => [key, tuple[index]]));
const trusted = trustedSources(ROOT, TRUSTED);
const predecessor = readSchemaTree(ROOT, PRE_CUTOVER, 'historical');
const anchor =
  ADMISSION_FLOOR.commit === PRE_CUTOVER.commit && ADMISSION_FLOOR.tree === PRE_CUTOVER.tree
    ? predecessor
    : readSchemaTree(ROOT, ADMISSION_FLOOR, 'anchor');

function evaluateTree(candidate, options = {}) {
  return evaluate({ sources: candidate.sources, graph: candidate.graph, trusted, ...options });
}

test('the pinned anchor reproduces the complete v2 tuple and the historical v1 tuple', () => {
  assert.deepEqual(kernelAnchorPins(anchor), FLOOR_PINS);
  const exact = evaluateTree(predecessor, { legacyPins: null });
  assert.deepEqual(exact.legacyDigests, Object.fromEntries(pins(CURRENT_TUPLE)));
  const v2 = evaluateTree(anchor, {
    schemaAdmission: { anchor, base: anchor, candidate: anchor },
    legacyPins: FLOOR_PINS,
    resolverRecord: recordFor(anchor),
  });
  assert.equal(v2.schemaAdmission.ok, true, v2.schemaAdmission.reason);
  assert.deepEqual(v2.legacyDigests, Object.fromEntries(FLOOR_PINS));
  assert.deepEqual(v2.pinnedModules, evaluateTree(anchor, { legacyPins: null }).pinnedModules);
});

function wpTailBlobs() {
  const blobs = new Map(predecessor.blobs);
  blobs.set(WP_MODULE, git(['show', `${WP_NEW.commit}:${WP_MODULE}`]));
  blobs.set(BARREL, `${predecessor.sources.get(BARREL)}export * from './exchange-rates';\n`);
  return blobs;
}

function evaluateWpTail(blobs) {
  const candidate = schemaTreeFromBlobs(blobs);
  return evaluateTree(candidate, {
    legacyPins: pins(PRE_CUTOVER_V2),
    schemaAdmission: { anchor: predecessor, base: predecessor, candidate },
    resolverRecord: recordFor(predecessor),
  });
}

for (const [file, change] of [
  ['scripts/pilot/import-pilot-database.ts', text => text + ' '],
  [
    'scripts/pilot/scenario_helpers.ts',
    text => text.replace("'./import-pilot-database'", "'./import-pilot-databasf'"),
  ],
]) {
  test(`a one-byte change to ${file} refuses the tail append`, () => {
    const blobs = wpTailBlobs();
    const original = Buffer.from(blobs.get(file));
    const changed = Buffer.from(change(original.toString()));
    const differences = original.filter((byte, index) => byte !== changed[index]).length;
    assert.equal(differences + changed.length - original.length, 1);
    blobs.set(file, changed.toString());
    const result = evaluateWpTail(blobs);
    assert.equal(result.schemaAdmission.ok, false);
    assert.equal(
      result.schemaAdmission.reason,
      `candidate: schema forward outside scan roots ${file}`
    );
  });
}

test('a third outside forwarder in scripts/pilot refuses the tail append', () => {
  const file = 'scripts/pilot/copied-forwarder.ts';
  const blobs = wpTailBlobs();
  blobs.set(file, blobs.get('scripts/pilot/import-pilot-database.ts'));
  const result = evaluateWpTail(blobs);
  assert.equal(result.schemaAdmission.ok, false);
  assert.equal(
    result.schemaAdmission.reason,
    `candidate: schema forward outside scan roots ${file}`
  );
});

test('WP-07 appended at the tail binds all three v2 pins with exact historical consumers', () => {
  const blobs = wpTailBlobs();
  const candidate = schemaTreeFromBlobs(blobs);
  const legacyPins = pins(PRE_CUTOVER_V2);
  const result = evaluateWpTail(blobs);
  assert.equal(result.schemaAdmission.ok, true, result.schemaAdmission.reason);
  assert.deepEqual(result.legacyDigests, Object.fromEntries(legacyPins));
  assert.deepEqual(
    result.violations.filter(({ rule }) => rule === 'pin' || rule === 'C1'),
    []
  );
  assert.ok(result.telemetry.legacyAccepted > 0);
  assert.ok(result.pinnedModules.includes(WP_MODULE));
  for (const name of ['exchangeRateBooks', 'exchangeRates'])
    assert.ok(result.tenantState.includes(`${WP_MODULE}#${name}`));
  assert.deepEqual(
    result.pinnedModules,
    evaluateTree(candidate, { legacyPins: null }).pinnedModules
  );
});

for (const [name, previous, successor, tuple] of [
  ['ACQ-3b', ACQ_OLD, ACQ_NEW, ACQ_TUPLE],
  [
    'WP-07 original',
    WP_OLD,
    WP_NEW,
    CURRENT_TUPLE.map((digest, index) => [digest, WP_SUCCESSOR[index]]),
  ],
]) {
  test(`${name} matches its independently reviewed exact transition`, () => {
    for (const object of [previous, successor]) {
      const snapshot = readSchemaTree(ROOT, object, 'historical');
      const result = evaluateTree(snapshot, { legacyPins: pins(tuple) });
      assert.deepEqual(
        result.violations.filter(({ rule }) => rule === 'pin' || rule === 'C1'),
        []
      );
      assert.ok(result.telemetry.legacyAccepted > 0);
    }
  });
}

test('ACQ-3b edits four existing schema modules and the structural path refuses', () => {
  const base = readSchemaTree(ROOT, ACQ_OLD, 'base');
  const candidate = readSchemaTree(ROOT, ACQ_NEW, 'candidate');
  const changes = [...base.sources].filter(
    ([file, text]) =>
      file.startsWith(`${SCHEMA}/`) && file !== BARREL && candidate.sources.get(file) !== text
  );
  assert.deepEqual(
    changes.map(([file]) => file),
    ['leads', 'membership-plans', 'subscriptions', 'tenant-entity-decomposition'].map(
      name => `${SCHEMA}/${name}.ts`
    )
  );
  const result = evaluateTree(candidate, {
    legacyPins: kernelAnchorPins(base),
    schemaAdmission: { anchor: base, base, candidate },
    resolverRecord: recordFor(base),
  });
  assert.equal(result.schemaAdmission.ok, false);
  assert.match(
    result.schemaAdmission.reason,
    /^candidate: changed kernel module packages\/database\/src\/schema\//u
  );
  assert.equal(result.violations.filter(({ rule }) => rule === 'pin').length, LEGACY.size);
});

for (const [role, input, reason] of [
  ['base', {}, 'missing base commit/tree'],
  ['anchor', { commit: '', tree: '' }, 'empty anchor commit/tree'],
  ['base', { commit: 'bad', tree: 'bad' }, 'invalid base commit/tree'],
  ['anchor', { commit: KERNEL_ANCHOR.commit, tree: 'd'.repeat(40) }, 'anchor tree mismatch'],
  ['base', { commit: KERNEL_ANCHOR.commit, tree: 'd'.repeat(40) }, 'base tree mismatch'],
]) {
  test(`Git input refuses ${reason}`, () => {
    assert.throws(() => readSchemaTree(ROOT, input, role), { message: reason });
    const result = evaluateTree(anchor, { schemaAdmission: { reason } });
    assert.equal(result.schemaAdmission.ok, false);
    assert.equal(result.schemaAdmission.reason, reason);
    assert.equal(result.violations.filter(({ rule }) => rule === 'pin').length, LEGACY.size);
  });
}

for (const [label, mode, content, reason] of [
  ['anchor', '120000', Buffer.from('other.ts'), 'non-regular blob'],
  ['base', '100644', Buffer.from([0xc3, 0x28]), 'malformed UTF-8 blob'],
]) {
  test(`${label} Git blob refuses ${reason}`, () => {
    const cwd = tmp('s2-admission-data');
    git(['init', '-q'], { cwd });
    const blob = git(['hash-object', '-w', '--stdin'], { cwd, input: content }).trim();
    const tree = git(['mktree'], { cwd, input: `${mode} blob ${blob}\tentry.ts\n` }).trim();
    const commit = git(
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@example.test',
        'commit-tree',
        tree,
        '-m',
        'data fixture',
      ],
      { cwd }
    ).trim();
    assert.throws(() => readSchemaTree(cwd, { commit, tree }, label), {
      message: `${label}: ${reason} entry.ts`,
    });
  });
}

for (const preexisting of [false, true]) {
  test(`Drizzle path retarget with unchanged lock integrity (preexisting=${preexisting})`, () => {
    const withAlias = new Map(predecessor.blobs);
    withAlias.set(
      'tsconfig.alias.json',
      JSON.stringify({ compilerOptions: { paths: { 'drizzle-orm/*': ['./outside/drizzle/*'] } } })
    );
    withAlias.set('outside/drizzle/pg-core.ts', 'export const pgTable = 1;');
    const base = preexisting ? schemaTreeFromBlobs(withAlias) : predecessor;
    const blobs = new Map(withAlias);
    blobs.set(WP_MODULE, git(['show', `${WP_NEW.commit}:${WP_MODULE}`]));
    blobs.set(BARREL, `${predecessor.sources.get(BARREL)}export * from './exchange-rates';\n`);
    const candidate = schemaTreeFromBlobs(blobs);
    assert.equal(candidate.inputs.get('pnpm-lock.yaml'), base.inputs.get('pnpm-lock.yaml'));
    assert.equal(
      candidate.graph.resolveSpecifier(WP_MODULE, 'drizzle-orm/pg-core').external,
      'drizzle-orm/pg-core'
    );
    const scan = resolverRecord =>
      evaluateTree(candidate, {
        legacyPins: pins(PRE_CUTOVER_V2),
        schemaAdmission: { anchor: predecessor, base, candidate },
        resolverRecord,
      });
    if (!preexisting)
      assert.equal(
        scan(recordFor(base)).schemaAdmission.reason,
        'candidate: resolver input changed tsconfig.alias.json'
      );
    // Even as an exact reviewed resolver transition, the builder alias still refuses.
    const result = scan(preexisting ? recordFor(base) : recordFor(base, candidate));
    assert.equal(result.schemaAdmission.ok, false);
    assert.equal(
      result.schemaAdmission.reason,
      'candidate: builder alias matches drizzle-orm/pg-core'
    );
    assert.ok(
      result.violations.some(
        ({ rule, detail }) => rule === 'C1' && detail.includes('depends on changed code')
      )
    );
  });
}

test('a workspace builder candidate under an outside-roots baseUrl is refused', () => {
  const common = new Map(predecessor.blobs);
  common.set(
    'tsconfig.base-url.json',
    JSON.stringify({ compilerOptions: { baseUrl: './fixture' } })
  );
  common.set('fixture/drizzle-orm/pg-core.ts', 'export const pgTable = 1;');
  const base = schemaTreeFromBlobs(common);
  const blobs = new Map(common);
  blobs.set(WP_MODULE, git(['show', `${WP_NEW.commit}:${WP_MODULE}`]));
  blobs.set(BARREL, `${predecessor.sources.get(BARREL)}export * from './exchange-rates';\n`);
  const candidate = schemaTreeFromBlobs(blobs);
  const result = evaluateTree(candidate, {
    legacyPins: pins(PRE_CUTOVER_V2),
    schemaAdmission: { anchor: predecessor, base, candidate },
    resolverRecord: recordFor(base),
  });
  assert.equal(
    result.schemaAdmission.reason,
    'candidate: workspace builder candidate drizzle-orm/pg-core'
  );
  assert.equal(result.schemaAdmission.ok, false);
});
