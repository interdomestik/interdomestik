// Authenticate the versioned kernel projection through the protected base and candidate.

import ts from 'typescript';
import { FLOOR_PINS, LEGACY } from './manifest.mjs';
import { hasParallelTarget } from './modules.mjs';
import { byCodeUnit } from './rules-digest.mjs';
import { schemaDestructuringExports } from './rules-schema-destructuring.mjs';
import { resolverComparison, resolverRecordProblem } from './rules-resolver-state.mjs';
import { forwardInventory } from './rules-schema-public.mjs';
import { tableAdmissionProblem } from './rules-schema-tables.mjs';
import { kernelWalk } from './rules-trust.mjs';
import { SCHEMA_DIR } from './schema-builder-imports.mjs';
import { provenanceProblem } from './schema-builder-provenance.mjs';
import { closureProblem, retainedKernelProblem } from './schema-kernel-comparison.mjs';
import {
  INBOUND_TRANSITION,
  inboundSequenceProblem,
  parseInboundTransition,
  parseRateBookTransition,
  RATE_BOOK_TRANSITION,
  rateBookTransition,
  schemaTransitionImage,
} from './schema-rate-book-transition.mjs';
import { parseSettledImage, SETTLED_IMAGE } from './settled-schema-image.mjs';
import { hasReceiptMigration } from './storage-receipt-prerequisite.mjs';
import { projectLeadSale } from './wp07-lead-sale-transition.mjs';
import { proveWp08SchemaTransition } from './wp08-schema-transition.mjs';

const BARREL = `${SCHEMA_DIR}index.ts`;
const APPEND = /^export \* from '\.\/([A-Za-z0-9_-]+)';\n$/u;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

export function kernelAnchorPins(tree) {
  return new Map([...LEGACY.keys()].map(key => [key, kernelWalk(tree.graph, key).versioned]));
}

function moduleProblem(tree, file, kind) {
  if (!tree.sources.has(file)) return `missing ${kind} ${file}`;
  if (!tree.sources.get(file).length) return `empty ${kind} ${file}`;
  if (tree.graph.sourceFileOf(file).parseDiagnostics.length) return `unparseable ${kind} ${file}`;
  if (!tree.graph.exportNames(file).size) return `no runtime exports in ${kind} ${file}`;
  return null;
}

function image(tree, role) {
  if (!tree) return { reason: `missing ${role} input` };
  const reject = reason => ({ reason: `${role}: ${reason}` });
  const barrel = moduleProblem(tree, BARREL, 'barrel');
  if (barrel) return reject(barrel);
  const walks = new Map();
  const reachable = new Set();
  for (const key of LEGACY.keys()) {
    const [file, name] = key.split('#');
    const problem = moduleProblem(tree, file, 'entry');
    if (problem) return reject(problem);
    if (
      !tree.graph
        .resolveExport(file, name)
        .some(origin => origin.file === file && origin.name === name)
    )
      return reject(`missing entry export ${key}`);
    const walk = kernelWalk(tree.graph, key);
    walks.set(key, walk);
    for (const module of walk.seen) reachable.add(module);
  }
  return { ...tree, walks, reachable };
}

function appendedExports(before, after) {
  const previous = before.sources.get(BARREL);
  const current = after.sources.get(BARREL);
  if (!current.startsWith(previous)) return { reason: 'barrel is not a byte-identical prefix' };
  const suffix = current.slice(previous.length);
  if (!suffix) return { lines: [], nodes: [] };
  if (!previous.endsWith('\n') || !suffix.endsWith('\n'))
    return { reason: 'unsupported appended barrel export' };
  const lines = suffix
    .slice(0, -1)
    .split('\n')
    .map(line => `${line}\n`);
  const source = after.graph.sourceFileOf(BARREL);
  const nodes = source.statements.filter(node => node.getStart(source) >= previous.length);
  if (nodes.length !== lines.length) return { reason: 'unsupported appended barrel export' };
  return { lines, nodes };
}

function appendedName(line, node) {
  const match = APPEND.exec(line);
  if (
    !match ||
    !ts.isExportDeclaration(node) ||
    node.exportClause ||
    node.attributes ||
    node.isTypeOnly ||
    node.moduleSpecifier?.text !== `./${match[1]}`
  )
    return null;
  return match[1];
}

function appendedTargets(before, after, accumulated) {
  const { lines, nodes, reason } = appendedExports(before, after);
  if (reason) return { reason };
  const existing = accumulated ? before.reachable : before.files;
  const added = new Set();
  for (const [index, line] of lines.entries()) {
    const name = appendedName(line, nodes[index]);
    if (!name) return { reason: 'unsupported appended barrel export' };
    const stem = `${SCHEMA_DIR}${name}`;
    const file = `${stem}.ts`;
    const problem = moduleProblem(after, file, 'new module');
    if (problem) return { reason: problem };
    if (added.has(file) || existing.has(file))
      return { reason: `new module already present ${file}` };
    const resolution = after.inventory.resolveSpecifier(BARREL, `./${name}`);
    if (!same(resolution.files, [file]) || hasParallelTarget(after.files, stem, file))
      return { reason: `ambiguous appended target ${file}` };
    added.add(file);
  }
  return { added: [...added] };
}

function compareKernel(before, after, accumulated, record, transition, settled) {
  const retained = retainedKernelProblem(before, after, transition);
  if (retained) return { reason: retained };
  const { reason, added } = appendedTargets(before, after, accumulated && !settled);
  if (reason) return { reason };
  const closure = closureProblem(before, after, added, transition);
  if (closure) return { reason: closure };
  if (after.resolution.violations.length)
    return { reason: `unmodeled resolver input ${after.resolution.violations[0].file}` };
  const resolver = resolverComparison(before, after, accumulated, record);
  return resolver ? { reason: resolver } : { added };
}

function schemaUseProblem(
  before,
  after,
  anchor,
  added,
  { accumulated, role, inventoryOf, transition, reviewedModules }
) {
  const reject = reason => `${role}: ${reason}`;
  const oldInventory = inventoryOf(before, accumulated ? 'anchor' : 'base');
  const newInventory = inventoryOf(after, role);
  if (oldInventory.reason || newInventory.reason) return oldInventory.reason ?? newInventory.reason;
  if (added.length === 0 && before.reachable.size === anchor.reachable.size) return null;
  const provenance = provenanceProblem(before, after);
  if (provenance) return reject(provenance);
  const destructuring = schemaDestructuringExports(after, newInventory).next().value;
  if (destructuring)
    return reject(`schema destructuring export ${destructuring.getSourceFile().fileName}`);
  if (newInventory.outsideForwards.length)
    return reject(`schema forward outside scan roots ${newInventory.outsideForwards[0]}`);
  const additions = tableAdmissionProblem(before, after, anchor, added, accumulated, {
    beforeInventory: oldInventory,
    afterInventory: newInventory,
    transition,
    reviewedModules,
  });
  return additions ? reject(additions) : null;
}

function compare(before, after, anchor, { role, inventoryOf, record, rateBook, floor }) {
  const accumulated = role !== 'candidate';
  const { reason: wp08Problem, reviewedModules } = proveWp08SchemaTransition(after);
  if (wp08Problem) return `${role}: ${wp08Problem}`;
  const sequence = inboundSequenceProblem(before.transition, after.transition, accumulated);
  if (sequence) return `${role}: ${sequence}`;
  const transition = rateBookTransition(before.transition, after.transition, accumulated, rateBook);
  const { reason, added } = compareKernel(before, after, accumulated, record, transition, !!floor);
  if (reason) return `${role}: ${reason}`;
  if (floor) {
    // Re-prove the historical tables and their retained consumers against the original floor.
    // The exact rate-book checks form supplies identities only after the kernel proof above.
    const historical = appendedTargets(floor, after, true);
    if (historical.reason) return `${role}: ${historical.reason}`;
    const { checks } = rateBookTransition(null, 'inbound', true, rateBook);
    const problem = schemaUseProblem(floor, after, floor, historical.added, {
      accumulated: true,
      role,
      inventoryOf,
      transition: { checks },
      reviewedModules,
    });
    if (problem) return problem;
  }
  return schemaUseProblem(before, after, floor ?? anchor, added, {
    accumulated,
    role,
    inventoryOf,
    transition,
    reviewedModules,
  });
}

function matchesPins({ walks }, pins) {
  return (
    pins?.size === LEGACY.size &&
    [...walks].every(([key, walk]) => pins.get(key) === walk.versioned)
  );
}

function settledFloor(anchor, input, record) {
  const invalid = { reason: 'anchor: invalid settled image record' };
  const settled = parseSettledImage(record);
  if (!settled) return invalid;
  const floor = image(input, 'floor');
  if (floor.reason) return floor;
  if (!matchesPins(floor, FLOOR_PINS)) return { reason: 'floor: v2 kernel digest mismatch' };
  if ([...floor.reachable].some(file => !anchor.reachable.has(file))) return invalid;
  const admitted = [...anchor.reachable]
    .filter(file => !floor.reachable.has(file))
    .sort(byCodeUnit);
  return same(admitted, settled.admitted) ? floor : invalid;
}

function checkoutProblem(candidate, scanGraph, sources) {
  for (const file of new Set([...sources.keys(), ...candidate.sources.keys()]))
    if (sources.get(file) !== candidate.sources.get(file))
      return `candidate: checkout differs from merge blob ${file}`;
  for (const [key, walk] of candidate.walks)
    if (!same([...walk.resolutions], [...kernelWalk(scanGraph, key).resolutions]))
      return `candidate: checkout resolver differs for ${key}`;
  return null;
}

function prepareAdmissionImages(
  input,
  pins,
  {
    transitionRecord = RATE_BOOK_TRANSITION,
    inboundRecord = INBOUND_TRANSITION,
    settledRecord = SETTLED_IMAGE,
    leadSaleRecord,
  }
) {
  const rateBook = parseRateBookTransition(transitionRecord);
  if (rateBook.reason) return rateBook;
  const inbound = parseInboundTransition(inboundRecord);
  if (inbound.reason) return inbound;
  const anchor = image(input?.anchor, 'anchor');
  if (anchor.reason) return anchor;
  if (!matchesPins(anchor, pins)) return { reason: 'anchor: v2 kernel digest mismatch' };
  const settled = schemaTransitionImage(anchor, rateBook, inbound) === 'inbound';
  const floor = settled ? settledFloor(anchor, input?.floor, settledRecord) : null;
  if (floor?.reason) return floor;
  const landed = image(input?.base, 'base');
  if (landed.reason) return landed;
  const checkout = image(input?.candidate, 'candidate');
  if (checkout.reason) return checkout;
  const projected = projectLeadSale(anchor, landed, checkout, leadSaleRecord);
  if (projected.reason) return projected;
  const base = projected.base === landed ? landed : image(projected.base, 'base');
  const candidate =
    projected.candidate === checkout ? checkout : image(projected.candidate, 'candidate');
  for (const tree of [base, candidate])
    tree.transition = settled ? null : schemaTransitionImage(tree, rateBook, inbound);
  return { anchor, floor, base, candidate, checkout, rateBook, settled };
}

export function proveSchemaAdmission(input, pins, scanGraph, sources, record, options = {}) {
  const fail = reason => ({ version: 2, ok: false, reason });
  if (input?.reason) return fail(input.reason);
  const recordProblem = resolverRecordProblem(record);
  if (recordProblem) return fail(recordProblem);
  const images = prepareAdmissionImages(input, pins, options);
  if (images.reason) return fail(images.reason);
  const { anchor, floor, base, candidate, checkout, rateBook, settled } = images;
  const inventories = new Map();
  const inventoryOf = (tree, role) => {
    if (!inventories.has(tree.allSources))
      inventories.set(tree.allSources, forwardInventory(tree, 'inventory'));
    const inventory = inventories.get(tree.allSources);
    return inventory.reason
      ? { reason: inventory.reason.replace(/^inventory:/u, `${role}:`) }
      : inventory;
  };
  const comparison = { inventoryOf, record, rateBook, floor };
  const reason =
    compare(anchor, base, anchor, { ...comparison, role: 'base' }) ??
    compare(base, candidate, anchor, { ...comparison, role: 'candidate' }) ??
    (rateBookTransition(null, base.transition, true, rateBook) &&
      compare(anchor, candidate, anchor, { ...comparison, role: 'next base', floor: null })) ??
    checkoutProblem(checkout, scanGraph, sources);
  if (reason) return fail(reason);
  const storageReceiptBase =
    (settled ? hasReceiptMigration(anchor) : base.transition === 'inbound') &&
    hasReceiptMigration(base);
  const storageReceiptCandidate = storageReceiptBase && hasReceiptMigration(candidate);
  return {
    version: 2,
    ok: true,
    reason: 'anchor and protected base verified',
    ...(storageReceiptBase && { storageReceiptBase, storageReceiptCandidate }),
  };
}
