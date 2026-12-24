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

// The authenticators per label, each pinned to the module that declares it. An import counts only when
// it resolves to that declaration, through aliases and barrels alike. A new or moved authenticator is a
// change of this table.
export const AUTHENTICATORS = Object.freeze({
  'secret-header': Object.freeze({ authorizeCronRequest: 'apps/web/src/app/api/cron/_auth.ts' }),
  signature: Object.freeze({
    verifyPaddleWebhook: 'packages/domain-membership-billing/src/paddle-webhooks/verify.ts',
  }),
  token: Object.freeze({
    getSharePack: 'apps/web/src/features/share-pack/share-pack.service.ts',
    resolveNpsSurveyTokenTenant: 'packages/database/src/public-token-tenant.ts',
    resolveSponsorOptOutTenant: 'packages/database/src/public-token-tenant.ts',
  }),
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

// An authenticator is an import that resolves to its pinned declaration: called by its name in this
// file, or as a member of the services that the route hands to its core, when the route itself imports
// it (`route`). Returns the pinned name, or null.
function authenticatorName(call, pins, resolver, route = null) {
  const callee = call.expression;
  const direct = ts.isIdentifier(callee);
  if (direct ? lexicalBindings(callee).length : !route) return null;
  const sf = direct ? callee.getSourceFile() : route;
  const imported = importsOf(sf).get(calleeName(call));
  const source = imported && resolver.source(sf.fileName, imported.specifier);
  const hit = source && resolver.resolve(source, imported.imported);
  const name = hit?.decl?.name?.getText();
  return name && Object.hasOwn(pins, name) && pins[name] === hit.file ? name : null;
}

// The function that calls the authenticator: the method itself, or a core function it calls
// directly (imported from a repository module); the ordering rule is judged in that function.
function authenticatedFunction({ root, file, fn, pins, parse, resolver }) {
  const route = fn.getSourceFile();
  const own = callsIn(fn.body).find(call => authenticatorName(call, pins, resolver));
  if (own) return { fn, file, auth: own, via: null, name: authenticatorName(own, pins, resolver) };
  const imports = importsOf(route);
  for (const call of callsIn(fn.body)) {
    const imported = ts.isIdentifier(call.expression) && imports.get(call.expression.text);
    const coreFile = imported && resolveModule(root, file, imported.specifier);
    const core =
      coreFile &&
      methodFunction({ decl: topLevelDeclarations(parse(coreFile)).get(imported.imported) });
    const auth =
      core && callsIn(core.body).find(inner => authenticatorName(inner, pins, resolver, route));
    if (auth) {
      const name = authenticatorName(auth, pins, resolver, route);
      return { fn: core, file: coreFile, auth, via: call, name };
    }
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
  const pins = AUTHENTICATORS[entry.authentication];
  const found = authenticatedFunction({
    root,
    file: target.file,
    fn: method,
    pins,
    parse,
    resolver,
  });
  if (!found) {
    const inline =
      entry.authentication === 'secret-header' ? inlineSecretProblem(method, entry.effect) : null;
    return done(inline ?? 'authenticator not called in the method or its direct core', own);
  }
  const effect = effectModule(root, found.file, found.fn, entry.effect) ?? own;
  const called = calleeName(found.auth);
  const imported =
    effectModule(root, found.file, found.fn, called) ??
    effectModule(root, target.file, method, called);
  // Where the route imports it from, and where it is declared: a denied test may replace neither.
  const authenticator = { ...imported, declaredIn: pins[found.name] };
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
    return done('no denial return between authenticator and effect', effect, authenticator);
  return done(null, effect, authenticator);
}

// The name bound to the authenticator's whole result: `const ingress = await authorize(...)`. A part
// taken out of the result does not say whether it refused.
function resultName(auth) {
  let node = auth;
  while (ts.isAwaitExpression(node.parent) || ts.isParenthesizedExpression(node.parent))
    node = node.parent;
  const decl = node.parent;
  return ts.isVariableDeclaration(decl) && decl.initializer === node && ts.isIdentifier(decl.name)
    ? decl.name.text
    : null;
}

// The condition holds when the authenticator refused: `!call`, `!name`, or that beside other reasons.
function testsRefusal(condition, auth, name) {
  const node = unwrap(condition);
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    return testsRefusal(node.left, auth, name) || testsRefusal(node.right, auth, name);
  if (!ts.isPrefixUnaryExpression(node) || node.operator !== ts.SyntaxKind.ExclamationToken)
    return false;
  const operand = unwrap(node.operand);
  return operand === auth || (ts.isIdentifier(operand) && operand.text === name);
}

const endsMethod = statement => {
  const last = ts.isBlock(statement) ? statement.statements.at(-1) : statement;
  return Boolean(last) && (ts.isReturnStatement(last) || ts.isThrowStatement(last));
};

function functionAround(node) {
  let current = node.parent;
  while (current && !ts.isFunctionLike(current)) current = current.parent;
  return current;
}

// The block that holds the statement holds the effect as well, so no path to the effect goes around it.
const dominates = (statement, effect) =>
  ts.isBlock(statement.parent) &&
  statement.parent.getStart() <= effect.getStart() &&
  effect.getEnd() <= statement.parent.getEnd();

// An `if` on the authenticator's refusal, before the first effect and in the function that calls the
// authenticator, whose branch always ends that function.
function denialReturnBetween(body, auth, effect) {
  const name = resultName(auth);
  let found = false;
  body.forEachChild(function visit(node) {
    if (
      ts.isIfStatement(node) &&
      node.getEnd() <= effect.getStart() &&
      dominates(node, effect) &&
      functionAround(node) === functionAround(auth) &&
      testsRefusal(node.expression, auth, name) &&
      endsMethod(node.thenStatement)
    )
      found = true;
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
