// CHK-04 (design §6.1): every server action has a literal wrapper definition; every route method is
// a registered machine entry or a literal session writing route; inline 'use server' functions
// are never compliant; nothing outside
// its test imports the public intake path.
import ts from 'typescript';
import { isDeepStrictEqual } from 'node:util';

import { createParser, lineOf, resolveModule, syntaxDigest } from './ast.mjs';
import { definitionCall, definitionProblem, routeDefinitionCall } from './chk04-definition.mjs';
import { protectedForwarder } from './chk04-forwarder.mjs';
import { createSchemaResolver } from './chk05-schema.mjs';
import { onlyRefuses } from './chk26-closures.mjs';
import { methodFunction } from './chk26-routes.mjs';
import { findTest } from './chk26-tests.mjs';
import { collectUnits, createExportResolver, implementationBinding } from './units.mjs';

export { literalProperties } from './chk04-definition.mjs';

// A problem class of its own, so that a method which starts to work is a new finding.
export const ONLY_REFUSES = 'route method only refuses and is not registered';
const PUBLIC_MODULE = 'apps/web/src/lib/safe-action.public.ts';
const PUBLIC_TEST = 'apps/web/src/lib/safe-action.public.test.ts';

function contractContext(root, parse, resolver = createExportResolver(root, parse)) {
  return { root, resolver, resolveSchema: createSchemaResolver(root, resolver) };
}

// Splits the server-action units into literal definitions and non-compliant units.
function analyseDefinitions(ctx, actions) {
  const definitions = [];
  const problems = [];
  for (const unit of actions) {
    const forwarder = protectedForwarder(unit, ctx.root, ctx.resolver);
    const target = forwarder ?? unit.target;
    const call = definitionCall(ctx.root, target, Boolean(forwarder));
    const result = call
      ? definitionProblem(call, ctx, target.file)
      : { problem: 'not a literal wrapper definition' };
    if (forwarder && !result.problem && !['role', 'self'].includes(result.kind))
      result.problem = 'protected forwarder must use a role or self definition';
    if (result.problem) problems.push({ id: unit.id, file: unit.file, message: result.problem });
    else definitions.push({ unit, declaration: target.decl, ...result });
  }
  return { definitions, problems };
}

export const publicDefinitions = (root, actions) =>
  analyseDefinitions(contractContext(root, createParser(root)), actions).definitions.filter(
    def => def.kind === 'public'
  );

function routeRegistered({ registry, parse, trusted, resolver }, unit) {
  if (!trusted?.registry || !unit.target?.decl) return false;
  const matches = entry =>
    entry.kind === 'route' && entry.module === unit.file && entry.method === unit.method;
  const approved = trusted.registry.entries.filter(matches);
  const candidate = registry.entries.filter(matches);
  if (approved.length !== 1 || !isDeepStrictEqual(candidate, approved)) return false;
  const before = trusted.resolver.resolve(unit.file, unit.method);
  const binding = implementationBinding(trusted.resolver, before);
  if (!binding || implementationBinding(resolver, unit.target) !== binding) return false;
  const { path, title } = approved[0].deniedTest;
  const baseTest = trusted.parse(path);
  const headTest = parse(path);
  return Boolean(
    baseTest &&
    headTest &&
    findTest(baseTest, title) &&
    findTest(headTest, title) &&
    syntaxDigest(baseTest) === syntaxDigest(headTest)
  );
}

function routeProblem(ctx, unit) {
  const call = routeDefinitionCall(ctx.root, unit);
  if (call) return definitionProblem(call, ctx, unit.file, unit.method).problem;
  if (routeRegistered(ctx, unit)) return undefined;
  return onlyRefuses(methodFunction(unit.target), {
    file: unit.target.file,
    resolver: ctx.resolver,
  })
    ? ONLY_REFUSES
    : 'route method is neither a trusted machine entry nor a literal defineRoute export';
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

function publicIntakeImporters(root, files, parse, resolver) {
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
          binding: implementationBinding(resolver, { file, decl: node }),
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
    'binding-catalogue.mjs',
    'registry.mjs',
    'chk04.mjs',
    'chk04-definition.mjs',
    'chk04-schema.mjs',
    'schema-syntax.mjs',
    'chk04-forwarder.mjs',
    'chk05-schema.mjs',
    'chk26-closures.mjs',
    'chk26-inert.mjs',
    'chk26-mocks.mjs',
    'chk26-routes.mjs',
    'chk26-tests.mjs',
  ],
  needsRegistry: true,
  run({ root, files, parse, registry, trusted }) {
    const { actions, inline, routes, resolver } = collectUnits({ root, files, parse });
    const ctx = { ...contractContext(root, parse, resolver), registry, parse, trusted };
    const { definitions, problems: findings } = analyseDefinitions(ctx, actions);
    // One definition exposed under several aliases is one name owner, not a duplicate.
    const owners = new Map();
    for (const def of definitions) {
      const decls = owners.get(def.name) ?? new Set();
      decls.add(def.declaration);
      owners.set(def.name, decls);
    }
    for (const def of definitions) {
      if (owners.get(def.name).size > 1)
        findings.push({
          id: def.unit.id,
          file: def.unit.file,
          message: `duplicate name ${def.name}`,
        });
      else if (def.kind === 'public')
        findings.push({
          id: def.unit.id,
          file: def.unit.file,
          message: 'public action admission is closed',
        });
    }
    const byId = new Map([...actions, ...routes].map(unit => [unit.id, unit.target]));
    const actionIds = new Set(actions.map(unit => unit.id));
    for (const unit of inline) {
      findings.push({ id: unit.id, file: unit.file, message: "inline 'use server' function" });
      byId.set(unit.id, { file: unit.file, decl: unit.node });
    }
    for (const unit of routes) {
      const message = routeProblem(ctx, unit);
      if (message) findings.push({ id: unit.id, file: unit.file, message });
    }
    const bindings = findings.map(finding =>
      implementationBinding(resolver, byId.get(finding.id), {
        followFunctions: actionIds.has(finding.id),
      })
    );
    for (const finding of publicIntakeImporters(root, files, parse, resolver)) {
      const { binding, ...details } = finding;
      bindings.push(binding);
      findings.push(details);
    }
    return { units: { export: actions.length, route: routes.length }, findings, bindings };
  },
};
