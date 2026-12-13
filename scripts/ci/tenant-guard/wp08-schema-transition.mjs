import { LEGACY } from './manifest.mjs';
import { sha256 } from './rules-digest.mjs';
import { kernelWalk } from './rules-trust.mjs';
import { SCHEMA_DIR } from './schema-builder-imports.mjs';
import { parseSource } from './syntax.mjs';
import { WP08_SCHEMA_TRANSITION } from './wp08-schema-transition-record.mjs';

const barrel = `${SCHEMA_DIR}index.ts`;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const empty = { reviewedModules: new Set() };

function matchesClosure(graph, source, entries, side) {
  const declaration = parseSource(barrel, source);
  const projection = {
    resolveSpecifier: (...args) => graph.resolveSpecifier(...args),
    sourceFileOf: file => (file === barrel ? declaration : graph.sourceFileOf(file)),
  };
  return [...LEGACY.keys()].every(
    key => kernelWalk(projection, key).versioned === entries[key][side]
  );
}

/**
 * Recognize only the owner-reviewed WP-08 block. A later append uses the ordinary
 * grammar: project back to this exact prefix before verifying its historical closure.
 */
export function proveWp08SchemaTransition(tree, record = WP08_SCHEMA_TRANSITION) {
  const { modules, entries, barrier } = record;
  const existing = tree.sources.get(barrel) ?? '';
  if (!modules.some(([file]) => tree.files.has(file)) && !existing.includes(barrier.suffix))
    return empty;

  const refused = { reason: 'WP-08 schema transition does not match its reviewed closure' };
  const before = existing.slice(0, barrier.length);
  const after = existing.slice(0, barrier.length + barrier.suffix.length);
  if (
    after !== before + barrier.suffix ||
    sha256(before) !== barrier.before ||
    sha256(after) !== barrier.after
  )
    return refused;

  const resolutions = tree.walks.values().next().value?.resolutions;
  if (
    modules.some(
      ([file, hash, edges]) =>
        !tree.sources.has(file) ||
        sha256(tree.sources.get(file)) !== hash ||
        !same(resolutions?.get(file), edges)
    ) ||
    !matchesClosure(tree.graph, before, entries, 0) ||
    !matchesClosure(tree.graph, after, entries, 1)
  )
    return refused;

  return { reviewedModules: new Set(modules.map(([file]) => file)) };
}
