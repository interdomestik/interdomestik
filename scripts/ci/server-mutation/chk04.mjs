// CHK-04 (design §6.1): every server action has a literal wrapper definition; every route method is
// a registered machine entry or a literal session writing route; inline 'use server' functions
// are never compliant; nothing outside
// its test imports the public intake path.
import ts from 'typescript';

import {
  hasExportModifier,
  importsOf,
  isUseServerModule,
  lineOf,
  resolveModule,
  unwrap,
} from './ast.mjs';
import { protectedForwarder } from './chk04-forwarder.mjs';
import { findTest } from './chk26-tests.mjs';
import { collectUnits } from './units.mjs';

const WRAPPER_MODULE = 'apps/web/src/lib/safe-action.ts';
const FACTORIES = new Set(['defineAction', 'defineFormAction']);
const PUBLIC_MODULE = 'apps/web/src/lib/safe-action.public.ts';
const PUBLIC_TEST = 'apps/web/src/lib/safe-action.public.test.ts';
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

function definitionCall(root, target) {
  const decl = target?.decl;
  if (!decl || !ts.isVariableDeclaration(decl) || !ts.isIdentifier(decl.name)) return null;
  if (!ts.isVarConst(decl)) return null;
  const call = unwrap(decl.initializer);
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return null;
  const sf = decl.getSourceFile();
  const imported = importsOf(sf).get(call.expression.text);
  if (!imported || !FACTORIES.has(imported.imported)) return null;
  if (resolveModule(root, target.file, imported.specifier) !== WRAPPER_MODULE) return null;
  return isUseServerModule(sf) ? call : null;
}

function definitionFields(props) {
  const name = unwrap(props.get('name'));
  if (!isStringLiteral(name)) return { problem: 'name is not a string literal' };
  const basis = literalProperties(unwrap(props.get('basis')));
  if (basis.error) return { problem: `basis: ${basis.error}` };
  const kind = unwrap(basis.props.get('kind'));
  if (!isStringLiteral(kind)) return { problem: 'basis.kind is not a string literal' };
  const subject = literalProperties(unwrap(props.get('subject')));
  if (subject.error) return { problem: `subject: ${subject.error}` };
  if (!isStringLiteral(unwrap(subject.props.get('type'))))
    return { problem: 'subject.type is not a string literal' };
  return { name: name.text, kind: kind.text, entry: unwrap(basis.props.get('entry')) };
}

function definitionProblem(call, method) {
  const { props, error } = literalProperties(unwrap(call.arguments[0]));
  if (error) return { problem: `definition: ${error}` };
  for (const key of ['name', 'basis', method ? 'method' : 'input', 'subject', 'handler'])
    if (!props.has(key)) return { problem: `definition has no own ${key}` };
  const fields = definitionFields(props);
  if (fields.problem) return fields;
  if (method) return routeFieldsProblem(props, fields.kind, method);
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
function routeDefinitionCall(unit) {
  const { target } = unit;
  if (target?.file !== unit.file) return null;
  const { decl } = target;
  if (!ts.isVariableDeclaration(decl) || !ts.isVarConst(decl)) return null;
  if (!ts.isIdentifier(decl.name) || decl.name.text !== unit.method) return null;
  if (!ts.isVariableStatement(decl.parent.parent) || !hasExportModifier(decl.parent.parent))
    return null;
  const call = unwrap(decl.initializer);
  if (!call || !ts.isCallExpression(call) || !ts.isIdentifier(call.expression)) return null;
  const binding = importsOf(decl.getSourceFile()).get(call.expression.text);
  return binding?.imported === 'defineRoute' && binding.specifier === '@/lib/safe-route'
    ? call
    : null;
}

// Splits the server-action units into literal definitions and non-compliant units.
export function analyseDefinitions(root, actions) {
  const definitions = [];
  const problems = [];
  for (const unit of actions) {
    const forwarder = protectedForwarder(unit);
    const call = definitionCall(root, forwarder ?? unit.target);
    const result = call ? definitionProblem(call) : { problem: 'not a literal wrapper definition' };
    if (forwarder && !result.problem && result.kind !== 'role' && result.kind !== 'self')
      result.problem = 'protected forwarder must use a role or self definition';
    if (result.problem) problems.push({ id: unit.id, file: unit.file, message: result.problem });
    else definitions.push({ unit, ...result });
  }
  return { definitions, problems };
}

export const publicDefinitions = (root, actions) =>
  analyseDefinitions(root, actions).definitions.filter(def => def.kind === 'public');

function publicBinding(registry, unit, entry, name) {
  const row = registry.entries.find(candidate => candidate.id === entry);
  if (row?.kind !== 'server-action' || row.operation !== name) return false;
  const binding = `${unit.file}#${unit.name}`;
  return `${row.module}#${row.export}` === binding || (row.aliases ?? []).includes(binding);
}

// Compliant (c): a route entry for exactly this file and method whose denied test exists by title.
function routeRegistered(registry, unit, parse) {
  return registry.entries.some(row => {
    if (row.kind !== 'route' || row.module !== unit.file || row.method !== unit.method)
      return false;
    const sf = parse(row.deniedTest.path);
    return Boolean(sf) && Boolean(findTest(sf, row.deniedTest.title));
  });
}

function routeProblem(registry, unit, parse) {
  const call = routeDefinitionCall(unit);
  if (call) return definitionProblem(call, unit.method).problem;
  if (!routeRegistered(registry, unit, parse))
    return 'route method is neither a registered machine entry nor a literal defineRoute export';
}

// A static import or re-export naming runPublicIntake (or `*`), or any dynamic import or require of
// the module: a dynamic import yields the whole module.
function importsPublicIntake(root, file, node) {
  const spec = node.moduleSpecifier?.text;
  if (spec) {
    const named = /runPublicIntake|\*/u.test(node.getText());
    return named && resolveModule(root, file, spec) === PUBLIC_MODULE;
  }
  if (!ts.isCallExpression(node)) return false;
  const dynamic =
    node.expression.kind === ts.SyntaxKind.ImportKeyword ||
    (ts.isIdentifier(node.expression) && node.expression.text === 'require');
  const [arg] = node.arguments;
  if (!dynamic || !arg || !ts.isStringLiteralLike(arg)) return false;
  return resolveModule(root, file, arg.text) === PUBLIC_MODULE;
}

function publicIntakeImporters(root, files, parse) {
  const out = [];
  for (const file of files) {
    if (!file.startsWith('apps/web/src/') || file === PUBLIC_MODULE || file === PUBLIC_TEST)
      continue;
    parse(file).forEachChild(function visit(node) {
      if (importsPublicIntake(root, file, node))
        out.push({
          id: `${file}#imports-runPublicIntake`,
          file,
          line: lineOf(node),
          message: 'imports runPublicIntake',
        });
      node.forEachChild(visit);
    });
  }
  return out;
}

export const CHK04 = {
  id: 'CHK-04',
  sources: [
    'ast.mjs',
    'units.mjs',
    'registry.mjs',
    'chk04.mjs',
    'chk04-forwarder.mjs',
    'chk26-tests.mjs',
  ],
  needsRegistry: true,
  run({ root, files, parse, registry }) {
    const { actions, inline, routes } = collectUnits({ root, files, parse });
    const { definitions, problems: findings } = analyseDefinitions(root, actions);
    // One definition exposed under several aliases is one name owner, not a duplicate.
    const owners = new Map();
    for (const def of definitions) {
      const decls = owners.get(def.name) ?? new Set();
      decls.add(def.unit.target.decl);
      owners.set(def.name, decls);
    }
    for (const def of definitions) {
      if (owners.get(def.name).size > 1)
        findings.push({
          id: def.unit.id,
          file: def.unit.file,
          message: `duplicate name ${def.name}`,
        });
      else if (def.kind === 'public' && !publicBinding(registry, def.unit, def.entry, def.name))
        findings.push({
          id: def.unit.id,
          file: def.unit.file,
          message: 'public definition not bound by the registry',
        });
    }
    for (const unit of inline)
      findings.push({ id: unit.id, file: unit.file, message: "inline 'use server' function" });
    for (const unit of routes) {
      const message = routeProblem(registry, unit, parse);
      if (message) findings.push({ id: unit.id, file: unit.file, message });
    }
    findings.push(...publicIntakeImporters(root, files, parse));
    return { units: { export: actions.length, route: routes.length }, findings };
  },
};
