// CHK-26: calls that may stand before the authenticator, because they only read the request, build a
// value or build the refusal. Everything unknown is a stray call. Repository functions are read, not
// trusted by name: each call inside them has to qualify as well.
import ts from 'typescript';

import {
  importCount,
  lexicalBindings,
  textOf,
  topLevelDeclarations,
  unshadowedImport,
  unwrap,
} from './ast.mjs';

const LIMITER_RE = /^enforceRateLimit\w*$/u;
const REQUEST_READ_RE =
  /(\.headers\.get|\.nextUrl(\.\w+)*\.searchParams\.get|\.searchParams\.get)$/u;
const VALUE_CLASSES = new Set(['Date', 'Headers', 'Response', 'URL']);
const CRYPTO = new Set(['crypto', 'node:crypto']);
const MAX_DEPTH = 3;

export const calleeName = call => {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  return null;
};

export function callsIn(node) {
  const out = [];
  node.forEachChild(function visit(child) {
    if (ts.isCallExpression(child) || ts.isNewExpression(child)) out.push(child);
    child.forEachChild(visit);
  });
  return out.sort((a, b) => a.getStart() - b.getStart());
}

// A refusal is three plain digits, 400 to 599. Node converts the number it is given (65736 becomes 200),
// so only a number that is its own status proves one.
const REFUSAL = /^[45]\d\d$/u;

// The refusal that a response's options plainly name, or null. It has to be written once, and nothing
// behind it may replace it: no spread, no computed key, no second status.
function plainRefusal(options) {
  const init = unwrap(options);
  if (!init || !ts.isObjectLiteralExpression(init)) return null;
  const at = init.properties.findIndex(p => p.name?.text === 'status');
  if (at < 0 || !ts.isPropertyAssignment(init.properties[at])) return null;
  const replaceable = init.properties
    .slice(at + 1)
    .some(p => !p.name || ts.isComputedPropertyName(p.name) || p.name.text === 'status');
  const value = unwrap(init.properties[at].initializer);
  const written = ts.isNumericLiteral(value) ? value.getText() : '';
  return !replaceable && REFUSAL.test(written) ? Number(written) : null;
}

const isGlobal = (node, name) =>
  ts.isIdentifier(node) &&
  node.text === name &&
  !lexicalBindings(node).length &&
  importCount(node.getSourceFile(), name) === 0;

export function isImportOf(node, name, specifiers) {
  const imported = ts.isIdentifier(node) && unshadowedImport(node);
  return Boolean(imported) && imported.imported === name && specifiers.has(imported.specifier);
}

const NEXT = new Set(['next/server']);
const isResponseJson = callee => {
  const object = ts.isPropertyAccessExpression(callee) && unwrap(callee.expression);
  return (
    Boolean(object) &&
    callee.name.text === 'json' &&
    (isGlobal(object, 'Response') || isImportOf(object, 'NextResponse', NEXT))
  );
};

// The plain refusal of `new Response(..)`, `Response.json(..)` or `NextResponse.json(..)`, or null. Any
// other function may ignore its options, and a spread argument moves them.
export function refusalStatus(node) {
  const builds =
    (ts.isNewExpression(node) && isGlobal(node.expression, 'Response')) ||
    (ts.isCallExpression(node) && isResponseJson(node.expression));
  const args = node.arguments ?? [];
  return builds && !args.some(ts.isSpreadElement) ? plainRefusal(args[1]) : null;
}

const bindingOf = node => {
  const [decl, duplicate] = ts.isIdentifier(node) ? lexicalBindings(node) : [];
  return duplicate ? undefined : decl;
};

export function constInitializer(node) {
  const decl = bindingOf(node);
  return decl && ts.isVariableDeclaration(decl) && ts.isVarConst(decl)
    ? unwrap(decl.initializer)
    : null;
}

// A module constant built by zod calls alone: a transform or refinement could run anything.
function isPlainSchema(node) {
  const init = constInitializer(node);
  if (!init || !topLevelDeclarations(node.getSourceFile()).has(node.text)) return false;
  let plain = ts.isCallExpression(init);
  (function visit(child) {
    if (ts.isFunctionLike(child)) plain = false;
    if (ts.isCallExpression(child)) {
      let root = child.expression;
      while (ts.isPropertyAccessExpression(root) || ts.isCallExpression(root))
        root = root.expression;
      if (!isImportOf(root, 'z', new Set(['zod']))) plain = false;
    }
    child.forEachChild(visit);
  })(init);
  return plain;
}

const isHash = node =>
  ts.isCallExpression(node) &&
  (isImportOf(node.expression, 'createHash', CRYPTO) ||
    (ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'update' &&
      isHash(node.expression.expression)));

function isInertMember(call, at) {
  const { name, expression } = call.expression;
  const object = unwrap(expression);
  const method = name.text;
  if (isResponseJson(call.expression)) return true;
  if (method === 'json' || method === 'text') {
    const decl = bindingOf(object);
    return Boolean(decl && ts.isParameter(decl));
  }
  if (method === 'safeParse') return isPlainSchema(object);
  if (method === 'update' || method === 'digest') return isHash(object);
  if (method === 'get') {
    const init = constInitializer(object);
    return Boolean(init && ts.isNewExpression(init) && isGlobal(init.expression, 'URL'));
  }
  if (method === 'catch') {
    const [handler, extra] = call.arguments;
    const inline = handler && !extra && ts.isArrowFunction(handler);
    return (
      Boolean(inline) &&
      ts.isCallExpression(object) &&
      isInert(object, at) &&
      callsIn(handler).every(inner => isInert(inner, at))
    );
  }
  // A header on a response that this function has just built or got from the limiter.
  if (method === 'set' && ts.isPropertyAccessExpression(object) && object.name.text === 'headers') {
    const init = constInitializer(unwrap(object.expression));
    return Boolean(init && ts.isCallExpression(init) && isInert(init, at));
  }
  return false;
}

function isInertFunction(call, at) {
  const callee = call.expression;
  if (at.depth >= MAX_DEPTH) return false;
  const imported = unshadowedImport(callee);
  const source = imported && at.resolver.source(at.file, imported.specifier);
  const hit = imported
    ? source && at.resolver.resolve(source, imported.imported)
    : { file: at.file, decl: bindingOf(callee) };
  const decl = hit?.decl;
  if (!decl) return false;
  const inside = { ...at, file: hit.file, depth: at.depth + 1 };
  if (ts.isNewExpression(call))
    return (
      ts.isClassDeclaration(decl) &&
      callsIn(decl).every(
        inner => inner.expression.kind === ts.SyntaxKind.SuperKeyword || isInert(inner, inside)
      )
    );
  const fn = ts.isVariableDeclaration(decl) ? unwrap(decl.initializer) : decl;
  const isFunction =
    fn && (ts.isFunctionDeclaration(fn) || ts.isArrowFunction(fn) || ts.isFunctionExpression(fn));
  if (
    !isFunction ||
    !fn.body ||
    fn.asteriskToken ||
    (ts.isVariableDeclaration(decl) && !ts.isVarConst(decl))
  )
    return false;
  if (fn.modifiers?.some(m => m.kind === ts.SyntaxKind.AsyncKeyword)) return false;
  const own = ts.isCallExpression(fn.body) ? [fn.body] : [];
  return [...own, ...callsIn(fn.body)].every(inner => isInert(inner, inside));
}

// `at` is { file, resolver, depth }: where the call stands and how its names resolve.
export function isInert(call, at) {
  const callee = call.expression;
  if (LIMITER_RE.test(calleeName(call) ?? '') || REQUEST_READ_RE.test(textOf(callee))) return true;
  if (ts.isNewExpression(call) && VALUE_CLASSES.has(textOf(callee)))
    return isGlobal(callee, textOf(callee));
  if (ts.isPropertyAccessExpression(callee)) return isInertMember(call, at);
  if (!ts.isIdentifier(callee)) return false;
  return isImportOf(callee, 'createHash', CRYPTO) || isInertFunction(call, at);
}

// Work that runs before `limit` is called: the calls ahead of it and those inside its own arguments.
export const strayBefore = (calls, limit, at) =>
  calls.find(
    call => call !== limit && call.getEnd() <= limit.getEnd() && !isInert(call, { ...at, depth: 0 })
  );
