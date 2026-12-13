import ts from 'typescript';

import {
  hasExportModifier,
  importCount,
  isUseServerModule,
  localDeclarations,
  resolveModule,
  uniqueImport,
  unwrap,
} from './ast.mjs';
import { actionSchemaProblem } from './chk04-schema.mjs';

const WRAPPER_MODULE = 'apps/web/src/lib/safe-action.ts';
const FACTORIES = new Set(['defineAction', 'defineFormAction']);
const WRITING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const isStringLiteral = node =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node));

// Own properties of a literal object with no spread, no computed key and no duplicate key.
export function literalProperties(node) {
  if (!node || !ts.isObjectLiteralExpression(node)) return { error: 'not an object literal' };
  const props = new Map();
  for (const property of node.properties) {
    if (ts.isSpreadAssignment(property)) return { error: 'spread element' };
    if (!property.name || ts.isComputedPropertyName(property.name))
      return { error: 'computed key' };
    const key = property.name.text ?? property.name.getText();
    if (props.has(key)) return { error: `duplicate key ${key}` };
    props.set(key, ts.isPropertyAssignment(property) ? property.initializer : property);
  }
  return { props };
}

export function definitionCall(root, target, viaForwarder) {
  const decl = target?.decl;
  if (!decl || !ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name)) return null;
  if (!ts.isVarConst(decl)) return null;
  const call = unwrap(decl.initializer);
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return null;
  const sf = decl.getSourceFile();
  if (
    localDeclarations(sf, decl.name.text).length !== 1 ||
    importCount(sf, decl.name.text) ||
    call.questionDotToken ||
    call.arguments.length !== 1
  )
    return null;
  const imported = uniqueImport(sf, call.expression.text);
  if (!imported || !FACTORIES.has(imported.imported)) return null;
  if (resolveModule(root, target.file, imported.specifier) !== WRAPPER_MODULE) return null;
  return isUseServerModule(sf) || viaForwarder ? call : null;
}

function immutableValue(expr, file, resolve) {
  let value = unwrap(ts.isShorthandPropertyAssignment(expr) ? expr.name : expr);
  const seen = new Set();
  let at = file;
  while (value && ts.isIdentifier(value)) {
    if (seen.has(value) || seen.size >= 32) return {};
    seen.add(value);
    const hit = resolve(value, at);
    if (!hit) return {};
    at = hit.file;
    value = unwrap(hit.init);
  }
  return { value, file: at };
}

const ROLE_SOURCE = 'packages/shared-auth/src/permissions.ts';

function rolesProblem(roles, file, ctx) {
  if (!roles) return 'basis.roles is missing';
  const list = immutableValue(roles, file, ctx.resolveSchema);
  if (!list.value || !ts.isArrayLiteralExpression(list.value) || !list.value.elements.length)
    return 'basis.roles is not a nonempty immutable list';
  const catalogue = ctx.resolver.resolve(ROLE_SOURCE, 'ROLES');
  const decl = catalogue?.decl;
  const { props } = literalProperties(
    decl && ts.isVariableDeclaration(decl) && ts.isVarConst(decl) ? unwrap(decl.initializer) : null
  );
  const roleNames = new Set(
    [...(props?.values() ?? [])].filter(isStringLiteral).map(role => role.text)
  );
  for (const element of list.value.elements) {
    const role = unwrap(element);
    if (isStringLiteral(role) && roleNames.has(role.text)) continue;
    if (
      !ts.isPropertyAccessExpression(role) ||
      role.questionDotToken ||
      !ts.isIdentifier(role.expression)
    )
      return 'basis.roles contains an unresolved role';
    const imported = uniqueImport(role.getSourceFile(), role.expression.text);
    const source = imported && resolveModule(ctx.root, list.file, imported.specifier);
    const hit = source && ctx.resolver.resolve(source, imported.imported);
    if (
      !hit?.decl ||
      hit.decl !== decl ||
      hit.file !== ROLE_SOURCE ||
      !isStringLiteral(props.get(role.name.text))
    )
      return 'basis.roles contains an unresolved role';
  }
  return null;
}

function definitionFields(props, ctx, file) {
  const name = unwrap(props.get('name'));
  if (!isStringLiteral(name)) return { problem: 'name is not a string literal' };
  const basisValue = immutableValue(props.get('basis'), file, ctx.resolveSchema);
  const basis = literalProperties(basisValue.value);
  if (basis.error) return { problem: `basis: ${basis.error}` };
  const kind = unwrap(basis.props.get('kind'));
  if (!isStringLiteral(kind)) return { problem: 'basis.kind is not a string literal' };
  const subject = literalProperties(unwrap(props.get('subject')));
  if (subject.error) return { problem: `subject: ${subject.error}` };
  if (!isStringLiteral(unwrap(subject.props.get('type'))))
    return { problem: 'subject.type is not a string literal' };
  if (kind.text === 'role') {
    const problem = rolesProblem(basis.props.get('roles'), basisValue.file, ctx);
    if (problem) return { problem };
  }
  return { name: name.text, kind: kind.text, entry: unwrap(basis.props.get('entry')) };
}

function inputSchemaProblem(props, ctx, file, method) {
  for (const part of method ? ['params', 'query', 'body'] : ['input']) {
    if (!props.has(part)) continue;
    const field = props.get(part);
    const expr = ts.isShorthandPropertyAssignment(field) ? field.name : field;
    const problem = actionSchemaProblem(expr, file, ctx);
    if (problem) return { problem: `${part}: ${problem}` };
  }
  return null;
}

export function definitionProblem(call, ctx, file, method) {
  const { props, error } = literalProperties(unwrap(call.arguments[0]));
  if (error) return { problem: `definition: ${error}` };
  for (const key of ['name', 'basis', method ? 'method' : 'input', 'subject', 'handler'])
    if (!props.has(key)) return { problem: `definition has no own ${key}` };
  const fields = definitionFields(props, ctx, file);
  if (fields.problem) return fields;
  if (method) {
    const limits = routeFieldsProblem(props, fields.kind, method);
    if (limits.problem) return limits;
  } else if (!['role', 'self', 'public'].includes(fields.kind)) {
    return { problem: 'action basis must be role or self' };
  }
  if (fields.kind !== 'public') {
    const failure = inputSchemaProblem(props, ctx, file, method);
    if (failure) return failure;
  }
  if (fields.kind === 'public' && !isStringLiteral(fields.entry))
    return { problem: 'basis.entry is not a string literal' };
  return { ...fields, entry: fields.entry?.text };
}

function routeFieldsProblem(props, kind, exportedMethod) {
  if (!WRITING_METHODS.has(exportedMethod))
    return { problem: 'defineRoute requires a writing method' };
  const method = unwrap(props.get('method'));
  if (!isStringLiteral(method) || method.text !== exportedMethod)
    return { problem: 'method is not a literal matching the route export' };
  if (kind !== 'role' && kind !== 'self')
    return { problem: 'defineRoute basis must be role or self' };
  return routeLimitsProblem(props);
}

function isPositiveIntegerLiteral(node) {
  if (!node || !ts.isNumericLiteral(node)) return false;
  const value = Number(node.text);
  return Number.isSafeInteger(value) && value > 0;
}

function routeLimitsProblem(props) {
  const maxBodyBytes = props.get('maxBodyBytes');
  if (maxBodyBytes && !ts.isNumericLiteral(maxBodyBytes))
    return { problem: 'maxBodyBytes is not a numeric literal' };

  const rateLimit = props.get('rateLimit');
  if (!rateLimit) return {};
  const limits = literalProperties(rateLimit);
  if (limits.error) return { problem: `rateLimit: ${limits.error}` };
  for (const key of ['limit', 'windowSeconds']) {
    if (!isPositiveIntegerLiteral(limits.props.get(key)))
      return { problem: `rateLimit.${key} is not a positive integer literal` };
  }
  return {};
}

// Compliant (d) is a direct export of a const definition in the route module.
export function routeDefinitionCall(root, unit) {
  const { target } = unit;
  if (target?.file !== unit.file) return null;
  const { decl } = target;
  if (!ts.isVariableDeclaration(decl) || !ts.isVarConst(decl)) return null;
  if (!ts.isIdentifier(decl.name) || decl.name.text !== unit.method) return null;
  if (!ts.isVariableStatement(decl.parent.parent) || !hasExportModifier(decl.parent.parent))
    return null;
  const call = unwrap(decl.initializer);
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return null;
  const sf = decl.getSourceFile();
  if (
    localDeclarations(sf, decl.name.text).length !== 1 ||
    importCount(sf, decl.name.text) ||
    call.questionDotToken ||
    call.arguments.length !== 1
  )
    return null;
  const binding = uniqueImport(sf, call.expression.text);
  return binding?.imported === 'defineRoute' &&
    binding.specifier === '@/lib/safe-route' &&
    resolveModule(root, unit.file, binding.specifier) === 'apps/web/src/lib/safe-route.ts'
    ? call
    : null;
}
