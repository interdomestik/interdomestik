// CHK-05: which object literals reach a write. A literal names its columns in the source, so only its
// spreads need parsed provenance. The same holds for a `.map` callback or a function of the same file
// that returns nothing but object literals with plain keys and no spread. A spread, a computed key, a
// returned parameter, an async function, an imported function or a mutated row stays unresolved.
import ts from 'typescript';

import { bindingMutations, lexicalBindings, unwrap } from './ast.mjs';
import { lookup } from './chk05-provenance.mjs';

// Check the backing binding as well as an alias to it or to one of its properties.
function mutatedBatch(expression, depth = 0) {
  const value = unwrap(expression);
  if (!value) return false;
  if (depth > 8) return true;
  if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value))
    return mutatedBatch(value.expression, depth + 1);
  if (!ts.isIdentifier(value)) return false;
  const [decl] = lexicalBindings(value);
  if (bindingMutations(value, decl).length) return true;
  if (!decl || !ts.isVariableDeclaration(decl)) return false;
  return mutatedBatch(decl.initializer, depth + 1);
}

const isExplicitProperty = property =>
  (ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property)) &&
  (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
  property.name.text !== '__proto__';

function isExplicitLiteral(expression) {
  const value = unwrap(expression);
  return Boolean(
    value && ts.isObjectLiteralExpression(value) && value.properties.every(isExplicitProperty)
  );
}

// Every value the function itself returns; the returns of nested functions are not its own.
function returnedExpressions(fn) {
  if (!ts.isBlock(fn.body)) return [fn.body];
  const out = [];
  fn.body.forEachChild(function visit(node) {
    if (ts.isFunctionLike(node) || ts.isClassLike(node)) return;
    if (ts.isReturnStatement(node)) out.push(node.expression);
    node.forEachChild(visit);
  });
  return out;
}

const isFunctionValue = node =>
  Boolean(node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node)));

// An inline function, or the one function of this file that the identifier is bound to for good.
function functionOf(expression) {
  if (isFunctionValue(expression)) return expression;
  if (!expression || !ts.isIdentifier(expression)) return null;
  const [decl, duplicate] = lexicalBindings(expression);
  if (!decl || duplicate || bindingMutations(expression, decl).length) return null;
  if (ts.isFunctionDeclaration(decl)) return decl.body ? decl : null;
  if (!ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name) || !ts.isVarConst(decl))
    return null;
  return isFunctionValue(decl.initializer) ? decl.initializer : null;
}

function returnsExplicitLiterals(expression) {
  const fn = functionOf(expression);
  if (!fn || fn.asteriskToken || fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword))
    return false;
  const returned = returnedExpressions(fn);
  return returned.length > 0 && returned.every(isExplicitLiteral);
}

function isExplicitCall(call, batch) {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return returnsExplicitLiterals(callee);
  return (
    batch &&
    ts.isPropertyAccessExpression(callee) &&
    callee.name.text === 'map' &&
    call.arguments.length === 1 &&
    returnsExplicitLiterals(call.arguments[0])
  );
}

// The value comes from a call that can only return literals with plain keys, directly or through an
// unchanged const. `batch` admits `.map`, whose result is a list of rows.
export function isExplicitRow(expression, batch = false, depth = 0) {
  const value = unwrap(expression);
  if (!value || depth > 8) return false;
  if (ts.isCallExpression(value)) return isExplicitCall(value, batch);
  if (!ts.isIdentifier(value) || mutatedBatch(value)) return false;
  const binding = lookup(value);
  return (
    binding?.kind === 'const' &&
    !binding.key &&
    isExplicitRow(binding.decl.initializer, batch, depth + 1)
  );
}

// Inspect every literal row. A mutation can change what reaches .values(), even when the
// initializer was empty or came from a parse. `pinned` turns the rule for literal rows off.
export function resolveObjects(expression, { batch, pinned = false }, depth = 0) {
  const value = unwrap(expression);
  if (!value || depth > 8) return { unresolved: [{ value: expression }] };
  if (ts.isObjectLiteralExpression(value)) return { objects: [value] };
  if (ts.isArrayLiteralExpression(value)) {
    const parts = value.elements.map(element =>
      resolveObjects(element, { batch, pinned }, depth + 1)
    );
    return {
      objects: parts.flatMap(p => p.objects ?? []),
      unresolved: parts.flatMap(p => p.unresolved ?? []),
    };
  }
  if (batch && mutatedBatch(value))
    return { unresolved: [{ value, problem: 'mutable batch provenance' }] };
  if (!pinned && isExplicitRow(value, batch)) return {};
  const binding = ts.isIdentifier(value) && lookup(value);
  const inner = binding?.kind === 'const' && !binding.key && unwrap(binding.decl.initializer);
  if (
    inner &&
    (ts.isObjectLiteralExpression(inner) ||
      ts.isArrayLiteralExpression(inner) ||
      ts.isIdentifier(inner))
  )
    return resolveObjects(inner, { batch, pinned }, depth + 1);
  return { unresolved: [{ value }] };
}
