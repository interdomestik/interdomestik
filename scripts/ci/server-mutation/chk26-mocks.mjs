// CHK-26: the module mocks of a denied test. What refuses has to be the real code, so a mock of the
// authenticator or of the library ends the proof, whether the test or a support file it imports sets it.
import ts from 'typescript';

import { SOURCE_RE, importsOf, isTestFile, resolveModule, textOf, unwrap } from './ast.mjs';

export function returnedObject(factory) {
  const fn = unwrap(factory);
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return null;
  const body = unwrap(fn.body);
  if (ts.isObjectLiteralExpression(body)) return body;
  const ret = ts.isBlock(fn.body) && fn.body.statements.findLast(ts.isReturnStatement);
  const value = ret && unwrap(ret.expression);
  return value && ts.isObjectLiteralExpression(value) ? value : null;
}

// The test runner also finds a TypeScript file under its JavaScript name: `./x.js` for `x.ts`.
const fileOf = (root, from, specifier) =>
  resolveModule(root, from, specifier) ??
  resolveModule(root, from, specifier.replace(/\.[mc]?jsx?$/u, ''));
export const resolvedSpecifier = (root, testPath, specifier) =>
  fileOf(root, testPath, specifier) ?? specifier;

// A query is part of the request, not of the file name. The one import that gives the text of the file
// and runs nothing is `?raw` alone. The test runner runs the file under `?x`, `?raw=1` or `?raw#x`, so
// every other query counts as code, also the few that run nothing (`?url`, `?raw&x`).
const withoutQuery = specifier => specifier.split('?', 1)[0];
const isText = specifier => /^[^?]*\?raw$/u.test(specifier);

// The file of an import with a query, found as Vite finds it (measured for every pair of extensions): the
// file as named, TypeScript under its JavaScript name, Vite's `resolve.extensions`, the folder's index.
const VITE_EXTENSIONS = ['.mjs', '.js', '.mts', '.ts', '.jsx', '.tsx', '.json'];
const VITE_INDEX = VITE_EXTENSIONS.map(extension => `/index${extension}`);
const TYPESCRIPT_OF = new Map([
  ['.js', ['.ts', '.tsx']],
  ['.jsx', ['.ts', '.tsx']],
  ['.mjs', ['.mts']],
  ['.cjs', ['.cts']],
]);
function queriedFile(root, from, name) {
  const find = (specifier, extensions) => resolveModule(root, from, specifier, extensions);
  // The test runner has aliases of its own for some workspace packages: refused, not guessed.
  if (name.startsWith('@interdomestik/')) return null;
  if (name.endsWith('/')) return find(name, VITE_INDEX);
  const extension = /\.[mc]?jsx?$/u.exec(name)?.[0] ?? '';
  const stem = name.slice(0, name.length - extension.length);
  return (
    find(name, ['']) ??
    find(stem, TYPESCRIPT_OF.get(extension) ?? []) ??
    find(name, [...VITE_EXTENSIONS, ...VITE_INDEX])
  );
}
const importedFile = (root, from, specifier) =>
  specifier.includes('?')
    ? queriedFile(root, from, withoutQuery(specifier))
    : fileOf(root, from, specifier);

// A relative or `@/` name that is no file itself and fits several (`x.ts` beside `x.mjs`, a file beside a
// folder's index). Which one is loaded is the test runner's order, so the name is refused. Without a
// query a JavaScript ending may stand for TypeScript, so what stands before it counts too.
function fitsSeveral(root, from, specifier) {
  const name = withoutQuery(specifier);
  const find = (base, extension) => resolveModule(root, from, base, [extension]);
  if (!/^(?:\.|@\/)/u.test(name) || find(name, '')) return false;
  const stem = name === specifier ? name.replace(/\.[mc]?jsx?$/u, '') : name;
  return [...VITE_EXTENSIONS, ...VITE_INDEX].filter(end => find(stem, end)).length > 1;
}

// A specifier that has to lead to a file of this repository: relative, `@/` or a workspace package.
const isLocal = specifier => /^(?:\.|@\/|@interdomestik\/)/u.test(specifier);

// `import type`, or a list in which every name is marked `type`: the test runner removes it. An empty
// list stays, as an import for its effect.
function takesOnlyTypes(node) {
  const clause = ts.isImportDeclaration(node) ? node.importClause : node;
  const list = ts.isImportDeclaration(node) ? clause?.namedBindings : node.exportClause;
  const names = list?.elements ?? [];
  return (
    Boolean(clause?.isTypeOnly) ||
    (!clause?.name && names.length > 0 && names.every(name => name.isTypeOnly))
  );
}

// The modules a file hands the reader on to. A test helper, known by its name or its use of vitest, is
// followed through every import. Any other module counts as production: only what it re-exports or loads
// for its effect alone is followed, not what it uses itself. A type import runs nothing.
function onward(file, source) {
  const isHelper = isTestFile(file) || /\b(?:vi|vitest)\b/u.test(source.text);
  return source.statements
    .filter(
      node =>
        ((ts.isExportDeclaration(node) && node.moduleSpecifier) ||
          (ts.isImportDeclaration(node) && (isHelper || !node.importClause))) &&
        !takesOnlyTypes(node)
    )
    .map(node => node.moduleSpecifier.text);
}

// The denied test and the modules it reaches, read once each; `missing` is a local import without a file,
// `several` one that fits more than one.
export function testSources({ root, sf, testPath, parse }) {
  const sources = [{ file: testPath, source: sf }];
  const seen = new Set([testPath]);
  for (const { file, source } of sources)
    for (const specifier of onward(file, source)) {
      if (fitsSeveral(root, file, specifier)) return { sources, several: specifier };
      const next = importedFile(root, file, specifier);
      if (!next && isLocal(specifier)) return { sources, missing: specifier };
      if (!next || isText(specifier) || seen.has(next) || !SOURCE_RE.test(next)) continue;
      seen.add(next);
      sources.push({ file: next, source: parse(next) });
    }
  return { sources, missing: null };
}

function callsOf(source, accept) {
  const out = [];
  source.forEachChild(function visit(node) {
    if (ts.isCallExpression(node) && accept(node)) out.push(node);
    node.forEachChild(visit);
  });
  return out;
}

// Every module mock in those files, as { call, file }.
const moduleMocks = sources =>
  sources.flatMap(({ file, source }) =>
    callsOf(source, node => ['vi.mock', 'vi.doMock'].includes(textOf(node.expression))).map(
      call => ({ call, file })
    )
  );

const OVERRIDE =
  /^(?:mock(?:ReturnValue|ResolvedValue|RejectedValue|Implementation)(?:Once)?|withImplementation)$/u;
const isExpected = node => {
  for (let at = node; at.parent; at = at.parent)
    if (ts.isCallExpression(at.parent) && textOf(at.parent.expression) === 'expect') return true;
  return false;
};
// Any handle that can give the function a result: a spy on it, `vi.mocked` of it outside an `expect`
// subject, or a mock method called on it. What is done with the handle later is not followed.
const overrides = (source, names) =>
  callsOf(source, node => {
    const callee = textOf(node.expression);
    const isHandle =
      callee === 'vi.spyOn' ||
      (callee === 'vi.mocked' && !isExpected(node)) ||
      (ts.isPropertyAccessExpression(node.expression) && OVERRIDE.test(node.expression.name.text));
    if (!isHandle) return false;
    let named = false;
    (function visit(child) {
      if ((ts.isIdentifier(child) || ts.isStringLiteralLike(child)) && names.has(child.text))
        named = true;
      child.forEachChild(visit);
    })(node);
    return named;
  }).length > 0;

const specifierOf = ({ arguments: [spec] }) =>
  spec && ts.isStringLiteralLike(spec) ? spec.text : null;

// The name of the original in a body that is exactly `const actual = await load(); return { ... };`.
function originalName(factory, load) {
  if (!ts.isBlock(factory.body) || factory.body.statements.length !== 2) return null;
  const [first, second] = factory.body.statements;
  if (!ts.isVariableStatement(first) || !ts.isReturnStatement(second)) return null;
  const { declarations } = first.declarationList;
  const [{ name, initializer }] = declarations;
  return declarations.length === 1 && isLoad(initializer, load) && ts.isIdentifier(name)
    ? name.text
    : null;
}
const isLoad = (node, load) => {
  const value = unwrap(node);
  return Boolean(value) && ts.isCallExpression(value) && textOf(value.expression) === load;
};

// The one form that keeps the real function: the factory loads the original and spreads it first, no
// other spread follows, and the name itself is absent or `vi.fn(actual.name)`.
function keepsOriginal(factory, name) {
  const object = returnedObject(factory);
  const load = object && unwrap(factory).parameters[0]?.name.getText();
  if (!load) return false;
  const actual = originalName(unwrap(factory), load);
  if (ts.isBlock(unwrap(factory).body) && !actual) return false;
  const [first, ...rest] = object.properties;
  if (!first || !ts.isSpreadAssignment(first)) return false;
  if (!isLoad(first.expression, load) && (!actual || textOf(first.expression) !== actual))
    return false;
  return rest.every(
    property =>
      ts.isPropertyAssignment(property) &&
      ts.isIdentifier(property.name) &&
      (property.name.text !== name ||
        (actual && textOf(property.initializer) === `vi.fn(${actual}.${name})`))
  );
}

// The authenticator is what refuses, so a denied test runs the real one. A mock of its module that is
// not understood, a mock of a module that is not named literally, a workspace module that its
// package does not export (the test runner finds it all the same), or a result given to the function
// itself counts as a replacement.
export function mocksAuthenticator({ root, authenticator, sources }) {
  const { imported, module, declaredIn } = authenticator;
  const replaced = moduleMocks(sources).some(({ call, file }) => {
    const specifier = specifierOf(call);
    if (specifier === null) return true;
    const target = resolvedSpecifier(root, file, specifier);
    if (target === specifier && specifier.startsWith('@interdomestik/')) return true;
    if (target !== module && target !== declaredIn) return false;
    return !(call.arguments[1] && keepsOriginal(call.arguments[1], imported));
  });
  if (replaced) return true;
  return sources.some(({ source }) => {
    const locals = [...importsOf(source)].filter(([, from]) => from.imported === imported);
    return overrides(source, new Set([imported, ...locals.map(([local]) => local)]));
  });
}

// The library is what refuses, so a test that replaces it proves nothing.
export const mocksLibrary = ({ library, sources }) =>
  moduleMocks(sources).some(({ call }) => [library, null].includes(specifierOf(call)));
