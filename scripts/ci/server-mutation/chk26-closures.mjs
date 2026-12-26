// CHK-26: the three guards of machine routes that are not an imported authenticator call: a constant
// that closes the route, a secret compared in the route itself, and an identity or job library.
import ts from 'typescript';

import {
  importsOf,
  lexicalBindings,
  textOf,
  topLevelDeclarations,
  uniqueImport,
  unwrap,
} from './ast.mjs';
import {
  callsIn,
  calleeName,
  constInitializer,
  isImportOf,
  isInert,
  refusalStatus,
} from './chk26-inert.mjs';

const onlyStatement = node => {
  if (!ts.isBlock(node)) return node;
  return node.statements.length === 1 ? node.statements[0] : null;
};
const returnedCall = node => {
  const statement = onlyStatement(node);
  const value = statement && ts.isReturnStatement(statement) && unwrap(statement.expression);
  return value && (ts.isCallExpression(value) || ts.isNewExpression(value)) ? value : null;
};

// closed-switch: the method begins with `if (CLOSED) return refusal()`, where CLOSED is an imported
// constant that is literally `true`. Opening the switch ends this proof and needs another entry.
export function closedSwitchProblem(fn, { file, resolver, effect }) {
  const first = ts.isBlock(fn.body) && fn.body.statements[0];
  const isSwitch = first && ts.isIfStatement(first) && !first.elseStatement;
  const name = isSwitch && ts.isIdentifier(first.expression) ? first.expression : null;
  const imported =
    name && !lexicalBindings(name).length && uniqueImport(fn.getSourceFile(), name.text);
  const source = imported && resolver.source(file, imported.specifier);
  const decl = source && resolver.resolve(source, imported.imported)?.decl;
  const closed =
    decl &&
    ts.isVariableDeclaration(decl) &&
    ts.isVarConst(decl) &&
    unwrap(decl.initializer)?.kind === ts.SyntaxKind.TrueKeyword;
  if (!closed) return 'method does not begin with a constant switch that is closed';
  const refusal = returnedCall(first.thenStatement);
  if (!refusal || !isInert(refusal, { file, resolver, depth: 0 }))
    return 'closed switch does not only return a refusal';
  return callsIn(fn.body).some(call => calleeName(call) === effect)
    ? null
    : `effect ${effect} not called in the method`;
}

// The method is one return of a response with one plain status from 400 to 599, and does nothing else.
export function onlyRefuses(fn, at) {
  const response = fn && ts.isBlock(fn.body) ? returnedCall(fn.body) : unwrap(fn?.body);
  if (!response || !(ts.isCallExpression(response) || ts.isNewExpression(response))) return false;
  return (
    refusalStatus(response) !== null &&
    [response, ...callsIn(response)].every(call => isInert(call, { ...at, depth: 0 }))
  );
}

const isNotFound = node => {
  const call = returnedCall(node);
  return Boolean(call) && isImportOf(call.expression, 'notFound', new Set(['next/navigation']));
};
const isEnvironment = node => /^process\.env\.[A-Z][A-Z0-9_]*$/u.test(textOf(node));

// `!S || <parameter>.headers.get('<name>') !== S`, with S read from the environment.
function isSecretCheck(condition, fn) {
  if (
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.BarBarToken
  )
    return false;
  const missing = unwrap(condition.left);
  const compare = unwrap(condition.right);
  const secret = ts.isPrefixUnaryExpression(missing) && unwrap(missing.operand);
  if (!secret || missing.operator !== ts.SyntaxKind.ExclamationToken || !ts.isIdentifier(secret))
    return false;
  const init = constInitializer(secret);
  if (!init || !isEnvironment(init)) return false;
  const request = fn.parameters[0]?.name.getText();
  return (
    ts.isBinaryExpression(compare) &&
    compare.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken &&
    textOf(compare.right) === secret.text &&
    /^'[a-z0-9-]+'\)$/u.test(textOf(compare.left).slice(`${request}.headers.get(`.length)) &&
    textOf(compare.left).startsWith(`${request}.headers.get(`)
  );
}

// `if (closed(process.env)) return notFound()`: a decision of the deployment, made without the request.
function isEnvironmentClosure(statement, decls, effect) {
  if (!ts.isIfStatement(statement) || statement.elseStatement) return false;
  const call = unwrap(statement.expression);
  if (!isNotFound(statement.thenStatement) || !ts.isCallExpression(call)) return false;
  const decl = ts.isIdentifier(call.expression) && decls.get(call.expression.text);
  return (
    Boolean(decl) &&
    ts.isFunctionDeclaration(decl) &&
    call.arguments.length === 1 &&
    textOf(call.arguments[0]) === 'process.env' &&
    !callsIn(decl).some(inner => calleeName(inner) === effect)
  );
}

const isSecretRead = statement =>
  ts.isVariableStatement(statement) &&
  statement.declarationList.declarations.every(d => d.initializer && isEnvironment(d.initializer));

// null: the method compares no secret itself. Otherwise its problem, or '' when the guard holds.
export function inlineSecretProblem(fn, effect) {
  const statements = ts.isBlock(fn.body) ? [...fn.body.statements] : [];
  const index = statements.findIndex(
    s => ts.isIfStatement(s) && isSecretCheck(unwrap(s.expression), fn)
  );
  if (index < 0) return null;
  if (!isNotFound(statements[index].thenStatement)) return 'secret check does not refuse';
  const decls = topLevelDeclarations(fn.getSourceFile());
  const stray = statements
    .slice(0, index)
    .find(s => !isSecretRead(s) && !isEnvironmentClosure(s, decls, effect));
  if (stray) return `statement before the secret check: ${textOf(stray).slice(0, 40)}`;
  // The effect is called behind the check, or inside the wrapper definition the method hands over to.
  const behind = statements.slice(index + 1).flatMap(callsIn);
  const reaches = behind.some(call => {
    if (calleeName(call) === effect) return true;
    const init = ts.isIdentifier(call.expression) && constInitializer(call.expression);
    return Boolean(init) && callsIn(init).some(inner => calleeName(inner) === effect);
  });
  return reaches ? '' : `effect ${effect} not called after the secret check`;
}

// Library factories by the module they must come from.
const LIBRARIES = new Map([
  ['toNextJsHandler', 'better-auth/next-js'],
  ['serve', 'inngest/next'],
  ['InngestCommHandler', 'inngest'],
]);
function libraryOf(call) {
  const name = calleeName(call);
  const specifier = LIBRARIES.get(name);
  return specifier && isImportOf(call.expression, name, new Set([specifier])) ? specifier : null;
}

// The library behind a factory call: called directly, or constructed by a function of the same file.
function factoryLibrary(call) {
  const direct = libraryOf(call);
  if (direct || !ts.isIdentifier(call.expression)) return direct;
  const local = topLevelDeclarations(call.getSourceFile()).get(call.expression.text);
  if (!local || !ts.isFunctionDeclaration(local)) return null;
  return callsIn(local).map(libraryOf).find(Boolean) ?? null;
}

function factoryCall(target, fn) {
  const decl = target?.decl;
  const asCall = node => (node && ts.isCallExpression(node) ? node : null);
  if (decl && ts.isVariableDeclaration(decl) && !ts.isIdentifier(decl.name))
    return asCall(unwrap(decl.initializer));
  const decls = fn ? topLevelDeclarations(fn.getSourceFile()) : new Map();
  const own = fn ? callsIn(fn.body) : [];
  // One step into a function of the same file, such as `const dispatch = request => handler.POST(request)`.
  const local = own.flatMap(call => {
    const decl = ts.isIdentifier(call.expression) && decls.get(call.expression.text);
    const body = decl && (ts.isVariableDeclaration(decl) ? unwrap(decl.initializer) : decl);
    return body && ts.isFunctionLike(body) ? callsIn(body) : [];
  });
  for (const call of [...own, ...local]) {
    const receiver = ts.isPropertyAccessExpression(call.expression) && call.expression.expression;
    const bound = receiver && ts.isIdentifier(receiver) && decls.get(receiver.text);
    const init = bound && ts.isVariableDeclaration(bound) && asCall(unwrap(bound.initializer));
    if (init && factoryLibrary(init)) return init;
  }
  return null;
}

// The files of the modules that the factory's arguments are imported from.
function argumentFiles(call, file, resolver) {
  const files = new Set();
  const imports = importsOf(call.getSourceFile());
  for (const argument of call.arguments)
    (function visit(node) {
      const imported = ts.isIdentifier(node) && imports.get(node.text);
      const source = imported && resolver.source(file, imported.specifier);
      const hit = source && resolver.resolve(source, imported.imported);
      if (hit?.file) files.add(hit.file);
      node.forEachChild(visit);
    })(argument);
  return files;
}

// One hop over the imports of `files`: the exports named `effect`, and the modules to look in next.
function importHop(files, effect, resolver) {
  const hits = new Map();
  const next = new Set();
  for (const from of files)
    for (const [local, imported] of resolver.table(from)?.imports ?? []) {
      const source = resolver.source(from, imported.specifier);
      if (local === effect)
        hits.set(`${source ?? imported.specifier}#${imported.imported}`, {
          module: source ?? imported.specifier,
          imported: imported.imported,
        });
      if (source) next.add(source);
    }
  return { hits, next };
}

// The effect runs behind the library, so the route does not import it. It is looked for in the modules
// that the factory's arguments come from, then in the modules those import, and has to be one export.
function effectBehind(call, file, effect, resolver) {
  let files = argumentFiles(call, file, resolver);
  for (let hop = 0; hop < 2 && files.size; hop += 1) {
    const { hits, next } = importHop(files, effect, resolver);
    if (hits.size) return hits.size === 1 ? [...hits.values()][0] : null;
    files = next;
  }
  return null;
}

export function libraryResult({ target, fn, effect, resolver }) {
  const call = factoryCall(target, fn);
  const library = call && factoryLibrary(call);
  if (!library) return { problem: 'no library authenticator', effect: null };
  return { problem: null, library, effect: effectBehind(call, target.file, effect, resolver) };
}
