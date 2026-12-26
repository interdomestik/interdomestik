import ts from 'typescript';
import { constDeclaration, descendants, hasName } from './member-acceptance-ast.test-support';
import { guardModule, web, type loadInventory } from './member-acceptance-inventory.test-support';
import { importBinding } from './member-acceptance-program.test-support';

type Inventory = ReturnType<typeof loadInventory>;
type Handler = ts.MethodDeclaration | ts.FunctionExpression | ts.ArrowFunction;
export const safeActionModule = `${web}lib/safe-action.ts`;

/**
 * The statement is `export const name = defineAction(definition);` on module level: the value of
 * the one declaration is the call itself, and the called name is imported from '@/lib/safe-action'.
 */
function exportedDefinition(inventory: Inventory, declared: ts.Node | undefined) {
  const decl = constDeclaration(declared);
  const call = decl?.initializer;
  const statement = decl?.parent.parent;
  if (
    !decl ||
    !ts.isIdentifier(decl.name) ||
    !call ||
    !ts.isCallExpression(call) ||
    !ts.isIdentifier(call.expression) ||
    !statement ||
    !ts.isVariableStatement(statement) ||
    !ts.isSourceFile(statement.parent) ||
    statement.declarationList.declarations.length !== 1 ||
    statement.modifiers?.map(modifier => modifier.kind).join() !== `${ts.SyntaxKind.ExportKeyword}`
  )
    return undefined;
  const specifier = importBinding(inventory.symbolAt(call.expression))?.specifier;
  return specifier !== undefined &&
    ts.isStringLiteralLike(specifier) &&
    specifier.text === '@/lib/safe-action' &&
    inventory.callsExport(call, safeActionModule, 'defineAction')
    ? call
    : undefined;
}

/** The one inline handler of a definition whose every property can be read from the source. */
function inlineHandler(call: ts.CallExpression): Handler | undefined {
  const [definition] = call.arguments;
  if (call.arguments.length !== 1 || !ts.isObjectLiteralExpression(definition)) return undefined;
  const { properties } = definition;
  if (!properties.every(prop => prop.name && ts.isIdentifier(prop.name))) return undefined;
  const handlers = properties.filter(prop => hasName(prop.name, 'handler'));
  if (handlers.length !== 1) return undefined;
  const [prop] = handlers;
  const fn = ts.isPropertyAssignment(prop) ? prop.initializer : prop;
  return ts.isMethodDeclaration(fn) || ts.isFunctionExpression(fn) || ts.isArrowFunction(fn)
    ? fn
    : undefined;
}

/** `{ a, b: c }`: names taken from one object, and nothing else. */
function isPlainObjectPattern(name: ts.BindingName) {
  return (
    ts.isObjectBindingPattern(name) &&
    name.elements.every(
      element =>
        ts.isIdentifier(element.name) &&
        (!element.propertyName || ts.isIdentifier(element.propertyName)) &&
        !element.dotDotDotToken &&
        !element.initializer
    )
  );
}

/**
 * The handler takes nothing, or its input as one plain object pattern. The wrapper hands over a
 * second value, a context whose session did not pass the admission; this form cannot name it.
 */
function takesOnlyInput(fn: Handler) {
  const [input, ...others] = fn.parameters;
  const plain =
    !input ||
    (others.length === 0 &&
      isPlainObjectPattern(input.name) &&
      !input.dotDotDotToken &&
      !input.initializer &&
      !input.questionToken);
  return plain && !descendants(fn).some(node => hasName(node, 'arguments'));
}

function onlyStatement(statement: ts.Statement) {
  if (!ts.isBlock(statement)) return statement;
  return statement.statements.length === 1 ? statement.statements[0] : undefined;
}

/** `const admission = await requireAdmittedMember(); if (!admission.ok) return admission.failure;` */
function admitsFirst(inventory: Inventory, fn: Handler) {
  if (!fn.body || !ts.isBlock(fn.body)) return false;
  const [first, second] = fn.body.statements;
  if (!first || !ts.isVariableStatement(first) || !second || !ts.isIfStatement(second))
    return false;
  const [declared, ...others] = first.declarationList.declarations;
  const admission = constDeclaration(declared);
  const result = admission?.initializer;
  if (
    others.length ||
    !admission ||
    !ts.isIdentifier(admission.name) ||
    !result ||
    !ts.isAwaitExpression(result) ||
    !ts.isCallExpression(result.expression) ||
    !inventory.callsExport(result.expression, guardModule, 'requireAdmittedMember')
  )
    return false;

  const symbol = inventory.symbolAt(admission.name);
  const readsAdmission = (node: ts.Expression | undefined, name: string) =>
    node !== undefined &&
    ts.isPropertyAccessExpression(node) &&
    hasName(node.name, name) &&
    symbol !== undefined &&
    inventory.symbolAt(node.expression) === symbol;
  const refused = second.expression;
  const refusal = onlyStatement(second.thenStatement);
  return (
    !second.elseStatement &&
    ts.isPrefixUnaryExpression(refused) &&
    refused.operator === ts.SyntaxKind.ExclamationToken &&
    readsAdmission(refused.operand, 'ok') &&
    refusal !== undefined &&
    ts.isReturnStatement(refusal) &&
    readsAdmission(refusal.expression, 'failure')
  );
}

/** Whether this declaration is written in the one admitted form of an action built by a call. */
export function definesAdmittedAction(inventory: Inventory, declared: ts.Node | undefined) {
  const call = exportedDefinition(inventory, declared);
  const fn = call && inlineHandler(call);
  return fn !== undefined && takesOnlyInput(fn) && admitsFirst(inventory, fn);
}

/** Whether this function is the handler of such an action, and so runs only behind its admission. */
export function isAdmittedActionHandler(inventory: Inventory, fn: ts.SignatureDeclaration) {
  const definition = ts.isMethodDeclaration(fn) ? fn.parent : fn.parent.parent;
  const call = definition?.parent;
  return (
    call !== undefined &&
    ts.isCallExpression(call) &&
    inlineHandler(call) === fn &&
    definesAdmittedAction(inventory, call.parent)
  );
}
