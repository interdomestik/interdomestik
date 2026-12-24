// CHK-26: the module mocks of a denied test. What refuses has to be the real code, so a mock of the
// authenticator or of the library ends the proof, whether the test or a support file it imports sets it.
import ts from 'typescript';

import { isTestFile, resolveModule, textOf, unwrap } from './ast.mjs';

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

// Every module mock that is in force in the denied test: its own and those of the test support files it
// imports, as { call, file }.
export function moduleMocks({ root, sf, testPath, parse }) {
  const supports = sf.statements
    .filter(ts.isImportDeclaration)
    .map(statement => resolveModule(root, testPath, statement.moduleSpecifier.text))
    .filter(file => file && isTestFile(file));
  const mocks = [];
  for (const file of [testPath, ...supports])
    parse(file).forEachChild(function visit(node) {
      if (ts.isCallExpression(node) && ['vi.mock', 'vi.doMock'].includes(textOf(node.expression)))
        mocks.push({ call: node, file });
      node.forEachChild(visit);
    });
  return mocks;
}

const specifierOf = ({ arguments: [spec] }) =>
  spec && ts.isStringLiteralLike(spec) ? spec.text : null;

// The name a factory gives the original module: `const actual = await load();`, or null.
function originalName(factory, load) {
  if (!ts.isBlock(factory.body)) return null;
  for (const statement of factory.body.statements)
    if (ts.isVariableStatement(statement))
      for (const { name, initializer } of statement.declarationList.declarations)
        if (isLoad(initializer, load) && ts.isIdentifier(name)) return name.text;
  return null;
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
// not understood, or a mock of a module that is not named literally, counts as a replacement.
export const mocksAuthenticator = ({ root, authenticator, mocks }) =>
  mocks.some(({ call, file }) => {
    const specifier = specifierOf(call);
    if (specifier === null) return true;
    const target = resolvedSpecifier(root, file, specifier);
    return (
      (target === authenticator.module || target === authenticator.declaredIn) &&
      !(call.arguments[1] && keepsOriginal(call.arguments[1], authenticator.imported))
    );
  });

// The library is what refuses, so a test that replaces it proves nothing.
export const mocksLibrary = ({ library, mocks }) =>
  mocks.some(({ call }) => [library, null].includes(specifierOf(call)));
