import ts from 'typescript';
import { SCHEMA_DIR } from './schema-builder-imports.mjs';
import { isRateBookImport } from './schema-rate-book-transition.mjs';

const BARREL = `${SCHEMA_DIR}index.ts`;
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);

function moduleSpecifier(node) {
  if (node.moduleSpecifier) return node.moduleSpecifier;
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference))
    return node.moduleReference.expression;
  return null;
}

function initialization(walk, tree, key, prior) {
  const ordered = new Set();
  const stack = new Set();
  let newCycle = false;
  function visit(file) {
    if (stack.has(file) && [...stack].some(member => !prior.has(member))) newCycle = true;
    if (ordered.has(file)) return;
    ordered.add(file);
    stack.add(file);
    const source = tree.graph.sourceFileOf(file);
    for (const node of source?.statements ?? []) {
      const specifier = moduleSpecifier(node);
      if (
        !specifier ||
        !ts.isStringLiteral(specifier) ||
        node.isTypeOnly ||
        node.importClause?.isTypeOnly
      )
        continue;
      for (const target of tree.graph.resolveSpecifier(file, specifier.text).files)
        if (walk.seen.has(target)) visit(target);
    }
    stack.delete(file);
  }
  visit(key.split('#')[0]);
  return { ordered: [...ordered].filter(file => prior.has(file)), newCycle };
}

function closureEdgesProblem(left, right, transition) {
  if (left.problems.length || right.problems.length)
    return `kernel closure incomplete ${left.problems[0] ?? right.problems[0]}`;
  for (const [file, edges] of left.resolutions) {
    const next = right.resolutions.get(file);
    if (!next) return `kernel edge changed ${file}`;
    const retained =
      file === transition?.import[0]
        ? next.filter(edge => !isRateBookImport(edge, transition.import))
        : next;
    if (!same(edges, file === BARREL ? retained.slice(0, edges.length) : retained))
      return `kernel edge changed ${file}`;
  }
  return null;
}

export function closureProblem(before, after, added, transition) {
  const targets = new Set(added);
  for (const [key, left] of before.walks) {
    const right = after.walks.get(key);
    const problem = closureEdgesProblem(left, right, transition);
    if (problem) return problem;
    const extra = [...right.seen].filter(file => !left.seen.has(file));
    if (extra.length !== targets.size || extra.some(file => !targets.has(file)))
      return `unexpected kernel module for ${key}`;
    const { ordered, newCycle } = initialization(right, after, key, left.seen);
    if (newCycle) return `new kernel initialization cycle for ${key}`;
    if (!same(ordered, initialization(left, before, key, left.seen).ordered))
      return `kernel initialization order changed for ${key}`;
  }
  return null;
}

export function retainedKernelProblem(before, after, transition) {
  for (const file of before.reachable) {
    if (
      file !== BARREL &&
      !transition?.retainedChanges.has(file) &&
      before.sources.get(file) !== after.sources.get(file)
    )
      return `changed kernel module ${file}`;
    if (!after.sources.has(file) || after.graph.sourceFileOf(file).parseDiagnostics.length)
      return `unparseable kernel module ${file}`;
  }
  return null;
}
