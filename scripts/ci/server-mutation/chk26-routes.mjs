// CHK-26 machine routes (design §6.2, r5 B3, r6 B11): the authenticator runs before the protected
// effect with a denial return between them; a closed route is one literal 410 return.
import ts from 'typescript';

import {
  importsOf,
  lexicalBindings,
  resolveModule,
  textOf,
  topLevelDeclarations,
  unwrap,
} from './ast.mjs';
import { closedSwitchProblem, inlineSecretProblem, libraryResult } from './chk26-closures.mjs';
import { calleeName, callsIn, strayBefore } from './chk26-inert.mjs';

// Authenticator identifiers per label, inventoried from the code at adoption (WP-02 part 1).
export const AUTHENTICATORS = Object.freeze({
  'secret-header': Object.freeze(['authorizeCronRequest']),
  signature: Object.freeze(['verifyPaddleWebhook']),
  token: Object.freeze([
    'getSharePack',
    'resolveNpsSurveyTokenTenant',
    'resolveSponsorOptOutTenant',
  ]),
});
// The function that implements a route method: declaration, function initializer or a local alias.
export function methodFunction(target) {
  let decl = target?.decl;
  for (let hops = 0; decl && hops < 4; hops += 1) {
    if (ts.isFunctionDeclaration(decl)) return decl.body ? decl : null;
    if (!ts.isVariableDeclaration(decl) || !decl.initializer) return null;
    const init = unwrap(decl.initializer);
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) return init;
    if (!ts.isIdentifier(init)) return null;
    decl = topLevelDeclarations(decl.getSourceFile()).get(init.text);
  }
  return null;
}

function isLiteralValue(node) {
  const value = unwrap(node);
  if (!value) return false;
  if (
    [ts.SyntaxKind.NullKeyword, ts.SyntaxKind.TrueKeyword, ts.SyntaxKind.FalseKeyword].includes(
      value.kind
    )
  )
    return true;
  if (
    ts.isStringLiteral(value) ||
    ts.isNumericLiteral(value) ||
    ts.isNoSubstitutionTemplateLiteral(value)
  )
    return true;
  if (ts.isArrayLiteralExpression(value)) return value.elements.every(isLiteralValue);
  if (ts.isObjectLiteralExpression(value))
    return value.properties.every(
      p =>
        ts.isPropertyAssignment(p) &&
        !ts.isComputedPropertyName(p.name) &&
        isLiteralValue(p.initializer)
    );
  return false;
}

function isStatus410(node) {
  const value = unwrap(node);
  if (!value || !ts.isObjectLiteralExpression(value) || !isLiteralValue(value)) return false;
  return value.properties.some(
    p => p.name.getText() === 'status' && unwrap(p.initializer).getText() === '410'
  );
}

// closed-410: exactly one statement, `return NextResponse.json(<lit>, { status: 410 })` or
// `return new Response(<lit>, { status: 410 })`, and no parameter is read.
export function closed410Problem(fn) {
  const statements = ts.isBlock(fn.body) ? fn.body.statements : null;
  if (statements?.length !== 1 || !ts.isReturnStatement(statements[0]))
    return 'closed-410 body is not exactly one return';
  const value = unwrap(statements[0].expression);
  const isJson = ts.isCallExpression(value) && textOf(value.expression) === 'NextResponse.json';
  const isResponse = ts.isNewExpression(value) && textOf(value.expression) === 'Response';
  const args = value?.arguments ?? [];
  if (
    !(isJson || isResponse) ||
    args.length !== 2 ||
    !isLiteralValue(args[0]) ||
    !isStatus410(args[1])
  )
    return 'closed-410 return is not a literal 410 response';
  const params = new Set(
    fn.parameters.flatMap(p => (ts.isIdentifier(p.name) ? [p.name.text] : ['<pattern>']))
  );
  if (params.has('<pattern>')) return 'closed-410 destructures its parameters';
  let used = false;
  fn.body.forEachChild(function visit(node) {
    if (ts.isIdentifier(node) && params.has(node.text)) used = true;
    node.forEachChild(visit);
  });
  return used ? 'closed-410 reads a parameter' : null;
}

// An authenticator is an import: called by its name in this file, or as a member of the services that
// the route hands to its core, when the route itself imports it (`route`).
function isAuthenticator(call, names, route = null) {
  const name = calleeName(call);
  if (!names.includes(name)) return false;
  const callee = call.expression;
  if (!ts.isIdentifier(callee)) return Boolean(route && importsOf(route).has(name));
  return !lexicalBindings(callee).length && importsOf(callee.getSourceFile()).has(name);
}

// The function that calls the authenticator: the method itself, or a core function it calls
// directly (imported from a repository module); the ordering rule is judged in that function.
function authenticatedFunction({ root, file, fn, names, parse }) {
  const route = fn.getSourceFile();
  const own = callsIn(fn.body).find(call => isAuthenticator(call, names));
  if (own) return { fn, file, auth: own, via: null };
  const imports = importsOf(route);
  for (const call of callsIn(fn.body)) {
    const imported = ts.isIdentifier(call.expression) && imports.get(call.expression.text);
    const coreFile = imported && resolveModule(root, file, imported.specifier);
    const core =
      coreFile &&
      methodFunction({ decl: topLevelDeclarations(parse(coreFile)).get(imported.imported) });
    const auth = core && callsIn(core.body).find(inner => isAuthenticator(inner, names, route));
    if (auth) return { fn: core, file: coreFile, auth, via: call };
  }
  return null;
}

// { problem, effect, authenticator, library }: problem is null when the method passes; effect and
// authenticator are the modules those callees come from (for the denied test's mocks), when they
// resolve; library is the module that a library route must not replace in its denied test.
export function routeProblem({ root, entry, target, parse, resolver }) {
  const method = methodFunction(target);
  const done = (problem, effect = null, authenticator = null) => ({
    problem,
    effect,
    authenticator,
  });
  if (entry.authentication === 'closed-410')
    return done(method ? closed410Problem(method) : 'method function not found');
  if (entry.authentication === 'library')
    return libraryResult({ target, fn: method, effect: entry.effect, resolver });
  if (!method) return done('method function not found');
  const own = effectModule(root, target.file, method, entry.effect);
  if (entry.authentication === 'closed-switch')
    return done(
      closedSwitchProblem(method, { file: target.file, resolver, effect: entry.effect }),
      own
    );
  const names = AUTHENTICATORS[entry.authentication];
  const found = authenticatedFunction({ root, file: target.file, fn: method, names, parse });
  if (!found) {
    const inline =
      entry.authentication === 'secret-header' ? inlineSecretProblem(method, entry.effect) : null;
    return done(inline ?? 'authenticator not called in the method or its direct core', own);
  }
  const effect = effectModule(root, found.file, found.fn, entry.effect) ?? own;
  const authenticator = effectModule(root, found.file, found.fn, calleeName(found.auth));
  const calls = callsIn(found.fn.body);
  const at = { file: found.file, resolver };
  // Before the authenticator only calls without an effect; with a direct core, the same holds for the
  // method's own calls before it delegates.
  const stray =
    strayBefore(calls, found.auth, at) ??
    (found.via && strayBefore(callsIn(method.body), found.via, { file: target.file, resolver }));
  if (stray) return done(`call before the authenticator: ${textOf(stray.expression)}`, effect);
  const first = calls.find(
    call => call.getStart() > found.auth.getEnd() && calleeName(call) === entry.effect
  );
  if (!first) return done(`effect ${entry.effect} not called after the authenticator`, effect);
  if (!denialReturnBetween(found.fn.body, found.auth, first))
    return done('no denial return between authenticator and effect', effect);
  return done(null, effect, authenticator);
}

function bindingNames(name) {
  if (ts.isIdentifier(name)) return [name.text];
  return (name.elements ?? []).flatMap(element =>
    ts.isOmittedExpression(element) ? [] : bindingNames(element.name)
  );
}

// Names bound to the authenticator's result: `const ingress = await authorize(...)` or a pattern.
function resultNames(auth) {
  let node = auth;
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent))
    node = node.parent;
  const decl = node.parent;
  return ts.isVariableDeclaration(decl) && decl.initializer === node
    ? new Set(bindingNames(decl.name))
    : new Set();
}

// The condition tests the authenticator's result: it contains the call or a name bound to it.
function testsResult(condition, auth, names) {
  let hit = condition === auth;
  condition.forEachChild(function visit(node) {
    if (node === auth || (ts.isIdentifier(node) && names.has(node.text))) hit = true;
    node.forEachChild(visit);
  });
  return hit;
}

// An `if` on the authenticator's result, with a `return` on its branch, before the first effect.
function denialReturnBetween(body, auth, effect) {
  const names = resultNames(auth);
  let found = false;
  body.forEachChild(function visit(node) {
    if (
      ts.isIfStatement(node) &&
      node.getEnd() <= effect.getStart() &&
      testsResult(node.expression, auth, names)
    ) {
      node.thenStatement.forEachChild(function inner(child) {
        if (ts.isReturnStatement(child)) found = true;
        child.forEachChild(inner);
      });
      if (ts.isReturnStatement(node.thenStatement)) found = true;
    }
    node.forEachChild(visit);
  });
  return found;
}

// The module an effect identifier is imported from, as a repo path or the bare specifier.
export function effectModule(root, file, fn, effect) {
  const imported = importsOf(fn.getSourceFile()).get(effect);
  if (!imported) return null;
  return {
    module: resolveModule(root, file, imported.specifier) ?? imported.specifier,
    imported: imported.imported,
  };
}
