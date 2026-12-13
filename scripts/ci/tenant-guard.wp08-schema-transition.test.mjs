import assert from 'node:assert/strict';
import path from 'node:path/posix';
import test from 'node:test';
import { LEGACY } from './tenant-guard/manifest.mjs';
import { sha256 } from './tenant-guard/rules-digest.mjs';
import { kernelWalk } from './tenant-guard/rules-trust.mjs';
import { SCHEMA_DIR } from './tenant-guard/schema-builder-imports.mjs';
import { parseSource } from './tenant-guard/syntax.mjs';
import { proveWp08SchemaTransition } from './tenant-guard/wp08-schema-transition.mjs';

const barrel = `${SCHEMA_DIR}index.ts`;
const prior = `${SCHEMA_DIR}prior.ts`;
const payment = `${SCHEMA_DIR}payment.ts`;
const suffix = "export * from './payment';\n";

function image(sources, redirect = new Map()) {
  const graph = {
    sourceFileOf: file => (sources.has(file) ? parseSource(file, sources.get(file)) : undefined),
    resolveSpecifier(file, specifier) {
      if (!specifier.startsWith('.')) return { files: [], external: specifier, unresolved: false };
      const target =
        redirect.get(specifier) ??
        path.resolve('/', path.dirname(file), specifier).slice(1) + '.ts';
      return { files: [target], external: null, unresolved: false };
    },
  };
  return {
    files: new Set(sources.keys()),
    sources,
    graph,
    walks: new Map([...LEGACY.keys()].map(key => [key, kernelWalk(graph, key)])),
  };
}

function fixture() {
  const before = "export * from './prior';\n";
  const after = before + suffix;
  const originals = new Map([
    [barrel, before],
    [prior, 'export const prior = 0;\n'],
    ...[...LEGACY.keys()].map(key => [key.split('#')[0], "import './schema/index';\n"]),
  ]);
  const admitted = new Map(originals);
  admitted.set(barrel, after);
  admitted.set(payment, "import './prior';\nexport const payment = 1;\n");
  const base = image(originals);
  const candidate = image(admitted);
  const entries = Object.fromEntries(
    [...LEGACY.keys()].map(key => [
      key,
      [base.walks.get(key).versioned, candidate.walks.get(key).versioned],
    ])
  );
  const edges = candidate.walks.values().next().value.resolutions.get(payment);
  return {
    base,
    admitted,
    record: {
      barrier: { length: before.length, before: sha256(before), after: sha256(after), suffix },
      entries,
      modules: [[payment, sha256(admitted.get(payment)), edges]],
    },
  };
}

test('admits only the fixed tables, with ordinary later schema exports outside the exception', () => {
  const { base, admitted, record } = fixture();
  assert.deepEqual(proveWp08SchemaTransition(base, record).reviewedModules, new Set());
  assert.deepEqual(
    proveWp08SchemaTransition(image(admitted), record).reviewedModules,
    new Set([payment])
  );
  admitted.set(barrel, admitted.get(barrel) + "export * from './later';\n");
  admitted.set(`${SCHEMA_DIR}later.ts`, 'export const later = 2;\n');
  assert.deepEqual(
    proveWp08SchemaTransition(image(admitted), record).reviewedModules,
    new Set([payment])
  );
});

for (const [name, mutate] of [
  ['edited prior module', sources => sources.set(prior, 'export const prior = 4;\n')],
  ['edited WP-08 blob', sources => sources.set(payment, 'export const payment = 3;\n')],
  ['missing WP-08 blob', sources => sources.delete(payment)],
  ['partially appended barrel', sources => sources.set(barrel, "export * from './prior';\n")],
  ['reordered barrel', sources => sources.set(barrel, suffix + "export * from './prior';\n")],
]) {
  test(`refuses ${name}`, () => {
    const { admitted, record } = fixture();
    mutate(admitted);
    assert.match(proveWp08SchemaTransition(image(admitted), record).reason, /reviewed closure/u);
  });
}

test('refuses changed resolved edges even if all named schema bytes match', () => {
  const { admitted, record } = fixture();
  const alternate = `${SCHEMA_DIR}alternate.ts`;
  admitted.set(alternate, admitted.get(prior));
  const redirect = new Map([['./prior', alternate]]);
  assert.match(
    proveWp08SchemaTransition(image(admitted, redirect), record).reason,
    /reviewed closure/u
  );
});
