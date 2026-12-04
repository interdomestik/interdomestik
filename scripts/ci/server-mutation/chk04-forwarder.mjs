// CHK-04 protected action adapters keep the exported function used by Next's transport.
import ts from 'typescript';

import { hasDefaultModifier, hasExportModifier, importsOf } from './ast.mjs';

function exportsLocal(statement, name) {
  if (ts.isExportAssignment(statement)) {
    const value = ts.skipOuterExpressions(statement.expression);
    return ts.isIdentifier(value) && value.text === name;
  }
  return (
    ts.isExportDeclaration(statement) &&
    !statement.isTypeOnly &&
    !statement.moduleSpecifier &&
    statement.exportClause &&
    ts.isNamedExports(statement.exportClause) &&
    statement.exportClause.elements.some(
      entry => !entry.isTypeOnly && (entry.propertyName ?? entry.name).text === name
    )
  );
}

function bindsName(pattern, name) {
  if (ts.isIdentifier(pattern)) return pattern.text === name;
  return pattern.elements.some(
    element => !ts.isOmittedExpression(element) && bindsName(element.name, name)
  );
}

// Count bindings before resolving them: the generic AST maps keep only one name in recovery ASTs.
function localDeclarations(sf, name) {
  const matches = [];
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement))
      for (const decl of statement.declarationList.declarations) {
        if (bindsName(decl.name, name)) matches.push(decl);
      }
    else if (!ts.isImportEqualsDeclaration(statement) && statement.name?.text === name)
      matches.push(statement);
  }
  return matches;
}

function importClauseCount(clause, name) {
  const defaultCount = Number(clause.name?.text === name);
  const bindings = clause.namedBindings;
  if (!bindings) return defaultCount;
  if (ts.isNamespaceImport(bindings)) return defaultCount + Number(bindings.name.text === name);
  return defaultCount + bindings.elements.filter(entry => entry.name.text === name).length;
}

function importCount(sf, name) {
  let count = 0;
  for (const statement of sf.statements) {
    if (ts.isImportEqualsDeclaration(statement)) {
      count += Number(statement.name.text === name);
    } else if (ts.isImportDeclaration(statement) && statement.importClause) {
      count += importClauseCount(statement.importClause, name);
    }
  }
  return count;
}

function forwardedNames(fn, call) {
  if (call.arguments.length !== fn.parameters.length) return null;
  const names = [];
  for (const [index, param] of fn.parameters.entries()) {
    if (
      !ts.isIdentifier(param.name) ||
      param.name.text === 'this' ||
      param.questionToken ||
      param.initializer ||
      param.dotDotDotToken ||
      param.modifiers?.length
    )
      return null;
    const arg = call.arguments[index];
    if (!ts.isIdentifier(arg) || arg.text !== param.name.text || names.includes(arg.text))
      return null;
    names.push(arg.text);
  }
  return names;
}

// Resolve one bare return to its private, same-file factory binding. The caller still validates the
// factory and the ordinary literal action definition.
export function protectedForwarder(unit) {
  const fn = unit.target?.decl;
  if (
    !fn ||
    !ts.isFunctionDeclaration(fn) ||
    !fn.name ||
    fn.name.text !== unit.name ||
    unit.target.file !== unit.file ||
    !ts.isSourceFile(fn.parent) ||
    !hasExportModifier(fn) ||
    hasDefaultModifier(fn) ||
    !fn.modifiers.some(modifier => modifier.kind === ts.SyntaxKind.AsyncKeyword) ||
    fn.asteriskToken ||
    fn.typeParameters?.length ||
    fn.body?.statements.length !== 1
  )
    return null;
  const [statement] = fn.body.statements;
  const call = ts.isReturnStatement(statement) && statement.expression;
  if (
    !call ||
    !ts.isCallExpression(call) ||
    call.questionDotToken ||
    call.typeArguments?.length ||
    !ts.isIdentifier(call.expression)
  )
    return null;
  const target = call.expression.text;
  const names = forwardedNames(fn, call);
  if (!names || names.includes(target)) return null;
  const sf = fn.parent;
  const declarations = localDeclarations(sf, target);
  const [decl] = declarations;
  const factory = declarations.length === 1 && ts.isVariableDeclaration(decl) && decl.initializer;
  if (
    !factory ||
    !ts.isIdentifier(decl.name) ||
    !ts.isVarConst(decl) ||
    hasExportModifier(decl.parent.parent) ||
    importCount(sf, target) !== 0 ||
    sf.statements.some(item => exportsLocal(item, target)) ||
    !ts.isCallExpression(factory) ||
    factory.questionDotToken ||
    factory.arguments.length !== 1 ||
    !ts.isIdentifier(factory.expression) ||
    localDeclarations(sf, factory.expression.text).length !== 0 ||
    importCount(sf, factory.expression.text) !== 1
  )
    return null;
  const imported = importsOf(sf).get(factory.expression.text)?.imported;
  let arity = 0;
  if (imported === 'defineAction') arity = 1;
  else if (imported === 'defineFormAction') arity = 2;
  return arity > 0 && names.length === arity ? { file: unit.file, decl } : null;
}
