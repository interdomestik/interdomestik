// CHK-26: the module mocks of a denied test. What refuses has to be the real code, so a mock of the
// authenticator or of the library ends the proof, whether the test or a support file it imports sets it.
import ts from 'typescript';

import { importsOf, isTestFile, resolveModule, textOf, unwrap } from './ast.mjs';

export function returnedObject(factory) {
  const fn = unwrap(factory);
  if (!fn || !(ts.isArrowFunction(fn) || ts.isFunctionExpression(fn))) return null;
  const body = unwrap(fn.body);
  if (ts.isObjectLiteralExpression(body)) return body;
  const ret = ts.isBlock(fn.body) && fn.body.statements.findLast(ts.isReturnStatement);
  const value = ret && unwrap(ret.expression);
  return value && ts.isObjectLiteralExpression(value) ? value : null;
}

export const resolvedSpecifier = (root, testPath, specifier) =>
  resolveModule(root, testPath, specifier) ?? specifier;

// The denied test and the test support files it imports.
export const testSources = ({ root, sf, testPath, parse }) => [
  { file: testPath, source: sf },
  ...sf.statements
    .filter(ts.isImportDeclaration)
    .map(statement => resolveModule(root, testPath, statement.moduleSpecifier.text))
    .filter(file => file && isTestFile(file))
    .map(file => ({ file, source: parse(file) })),
];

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

const OVERRIDE = /^mock(?:ReturnValue|ResolvedValue|RejectedValue|Implementation)(?:Once)?$/u;
// `vi.mocked(name).mockResolvedValue(...)`, `vi.spyOn(module, 'name').mockReturnValue(...)` and the like.
const overrides = (source, names) =>
  callsOf(source, node => {
    const callee = node.expression;
    if (!ts.isPropertyAccessExpression(callee) || !OVERRIDE.test(callee.name.text)) return false;
    let named = false;
    (function visit(child) {
      if ((ts.isIdentifier(child) || ts.isStringLiteralLike(child)) && names.has(child.text))
        named = true;
      child.forEachChild(visit);
    })(callee.expression);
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
// not understood, a mock of a module that is not named literally, or a result given to the function
// itself counts as a replacement.
export function mocksAuthenticator({ root, authenticator, sources }) {
  const { imported, module, declaredIn } = authenticator;
  const replaced = moduleMocks(sources).some(({ call, file }) => {
    const specifier = specifierOf(call);
    if (specifier === null) return true;
    const target = resolvedSpecifier(root, file, specifier);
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
