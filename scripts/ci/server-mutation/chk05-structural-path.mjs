import ts from 'typescript';

import { shortHash, textOf } from './ast.mjs';

const LOOPS = new Set([
  ts.SyntaxKind.ForStatement,
  ts.SyntaxKind.ForOfStatement,
  ts.SyntaxKind.ForInStatement,
  ts.SyntaxKind.WhileStatement,
  ts.SyntaxKind.DoStatement,
]);
const isCallback = node =>
  ts.isFunctionLike(node) && Boolean(node.parent) && ts.isCallExpression(node.parent);
const isRootFunction = node =>
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node) ||
  ((ts.isArrowFunction(node) || ts.isFunctionExpression(node)) && !isCallback(node));

const switchOf = clause => shortHash(textOf(clause.parent.parent.expression));
function loopHeader(node) {
  const text = textOf(node);
  return shortHash(text.slice(0, text.indexOf(textOf(node.statement))));
}

// A construct's identity, independent of its position among siblings (r5 B8, r6).
function constructLabel(node) {
  if (ts.isIfStatement(node)) return `if(${shortHash(textOf(node.expression))})`;
  if (ts.isTryStatement(node)) return 'try';
  if (ts.isCaseClause(node))
    return `switch(${switchOf(node)}).case(${shortHash(textOf(node.expression))})`;
  if (ts.isDefaultClause(node)) return `switch(${switchOf(node)}).default`;
  if (LOOPS.has(node.kind)) return `loop(${loopHeader(node)})`;
  if (isCallback(node))
    return `cb(${shortHash(textOf(node.parent.expression))})#${node.parent.arguments.indexOf(node)}`;
  return null;
}

function branchOf(node, child) {
  if (ts.isIfStatement(node)) return child === node.elseStatement ? '.else' : '.then';
  if (ts.isTryStatement(node)) {
    if (child === node.tryBlock) return '.block';
    return child === node.finallyBlock ? '.finally' : '.catch';
  }
  return '';
}

// Constructs at the same level as `node`: statements of its container, or callbacks of calls at
// the same block level.
function siblingsOf(node) {
  const container = node.parent;
  if (ts.isCaseBlock(container)) return container.clauses;
  if (!isCallback(node)) return container.statements ?? [];
  let block = container;
  while (block && !ts.isBlock(block) && !ts.isSourceFile(block)) block = block.parent;
  const out = [];
  block?.forEachChild(function visit(child) {
    if (isCallback(child)) out.push(child);
    if (!ts.isBlock(child) && !ts.isFunctionLike(child)) child.forEachChild(visit);
    else if (ts.isFunctionLike(child)) return;
  });
  return out;
}

export function structuralPath(call) {
  const parts = [];
  let ambiguous = false;
  let child = call;
  for (let node = call.parent; node && !ts.isSourceFile(node); child = node, node = node.parent) {
    const label = constructLabel(node);
    if (label) {
      parts.unshift(label + branchOf(node, child));
      if (
        siblingsOf(node).some(
          other => other !== node && other.kind === node.kind && constructLabel(other) === label
        )
      )
        ambiguous = true;
    }
    if (isRootFunction(node)) break;
  }
  return { path: parts.join('/') || 'body', ambiguous };
}
