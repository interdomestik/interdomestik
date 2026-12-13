// CHK-04 protected action adapters keep the exported function used by Next's transport.
import ts from 'typescript';

import {
  hasDefaultModifier,
  hasExportModifier,
  importCount,
  localDeclarations,
  resolveModule,
  reviewedDeclaration,
  uniqueImport,
} from './ast.mjs';

const CONTACT_ENTRY = 'apps/web/src/actions/office-agent-contact.ts';
const CONTACT_CORE = 'apps/web/src/actions/office-agent-contact.core.ts';
const REFUSALS = 'apps/web/src/lib/safe-action.types.ts';

// Reviewed in #2370. Bind the projection and its refusal classifier independently of the core.
function projectedContact(root, resolver, unit, fn, projectorCall) {
  if (unit.file !== CONTACT_ENTRY || projectorCall.arguments.length !== 1) return null;
  const sf = fn.getSourceFile();
  const [call] = projectorCall.arguments;
  if (!bareCall(call)) return null;
  const names = forwardedNames(fn, call);
  if (
    names?.length !== 1 ||
    names.includes(call.expression.text) ||
    names.includes(projectorCall.expression.text)
  )
    return null;
  const binding = uniqueImport(sf, projectorCall.expression.text);
  const coreImport = uniqueImport(sf, call.expression.text);
  if (
    binding?.imported !== 'concealContactScope' ||
    !coreImport ||
    resolveModule(root, unit.file, binding.specifier) !== CONTACT_CORE ||
    resolveModule(root, unit.file, coreImport.specifier) !== CONTACT_CORE
  )
    return null;
  const projector = resolver.resolve(CONTACT_CORE, binding.imported);
  const core = resolver.resolve(CONTACT_CORE, coreImport.imported);
  if (
    projector?.file !== CONTACT_CORE ||
    core?.file !== CONTACT_CORE ||
    !core.decl ||
    !ts.isVariableDeclaration(core.decl) ||
    !ts.isVarConst(core.decl)
  )
    return null;
  const coreSf = projector.decl.getSourceFile();
  if (
    reviewedDeclaration(
      coreSf,
      'concealContactScope',
      '42be0c3e6c9ebd4ce63065f1451e9f98af55baf413a7cc43535ea0d9c364aa28'
    ) !== projector.decl
  )
    return null;
  const classifier = uniqueImport(coreSf, 'isRefusalCode');
  if (
    classifier?.imported !== 'isRefusalCode' ||
    resolveModule(root, CONTACT_CORE, classifier.specifier) !== REFUSALS
  )
    return null;
  const hit = resolver.resolve(REFUSALS, classifier.imported);
  const refusalSf = hit?.decl?.getSourceFile();
  if (
    !refusalSf ||
    hit.file !== REFUSALS ||
    reviewedDeclaration(
      refusalSf,
      'isRefusalCode',
      'a8c5eb45c7b56a8a7ab2a9837e4a629c58cfac495fb4898de08f101c594e0c68'
    ) !== hit.decl ||
    !reviewedDeclaration(
      refusalSf,
      'REFUSAL_CODES',
      '930ab281e9084986e93638adb596a6070f78c023dfddf1aa987995d8deea5c72'
    )
  )
    return null;
  const coreName = core.decl.name;
  if (
    !ts.isIdentifier(coreName) ||
    localDeclarations(coreSf, coreName.text).length !== 1 ||
    importCount(coreSf, coreName.text)
  )
    return null;
  return core;
}

const bareCall = call =>
  call &&
  ts.isCallExpression(call) &&
  !call.questionDotToken &&
  !call.typeArguments?.length &&
  ts.isIdentifier(call.expression);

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
export function protectedForwarder(unit, root, resolver) {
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
  if (!bareCall(call)) return null;
  const projected = resolver && projectedContact(root, resolver, unit, fn, call);
  if (projected) return projected;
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
    !uniqueImport(sf, factory.expression.text)
  )
    return null;
  const imported = uniqueImport(sf, factory.expression.text)?.imported;
  let arity = 0;
  if (imported === 'defineAction') arity = 1;
  else if (imported === 'defineFormAction') arity = 2;
  return arity > 0 && names.length === arity ? { file: unit.file, decl } : null;
}
