#!/usr/bin/env node
// Source-only check for browser-session writes whose entry point lacks the shared origin guard.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

import {
  createParser,
  importsOf,
  lineOf,
  listSourceFiles,
  ScanError,
  unwrap,
} from './server-mutation/ast.mjs';
import { literalProperties } from './server-mutation/chk04.mjs';
import { methodFunction } from './server-mutation/chk26-routes.mjs';
import { createExportResolver } from './server-mutation/units.mjs';
import {
  createRouteBindings,
  hasSessionWriteEffects,
  MEMBER_ACCEPTANCE,
  resolveSessionWriteModule,
} from './session-write-effects.mjs';

const WEB = 'apps/web/src';
const APP = `${WEB}/app`;
const GUARD = `${WEB}/lib/safe-route.origins#guardSessionWrite`;
const DEFINE_ROUTE = `${WEB}/lib/safe-route#defineRoute`;
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
const WRITE_MEDIA_TYPES = new Set(['application/json', 'multipart/form-data']);

const EXCLUSIONS = new Map([
  [`${APP}/api/auth/[...all]/route.ts#POST`, 'Better Auth owns the browser origin check'],
  [`${APP}/api/webhooks/paddle/route.ts#POST`, 'Paddle webhook requires a verified signature'],
  [
    `${APP}/api/webhooks/paddle/[entity]/route.ts#POST`,
    'Paddle webhook requires a verified signature',
  ],
  [
    `${APP}/api/cron/crm/forecast-snapshots/backfill/route.ts#POST`,
    'Cron requires bearer authorization',
  ],
  [`${APP}/api/inngest/route.ts#POST`, 'Inngest validates the request signature'],
  [`${APP}/api/inngest/route.ts#PUT`, 'Inngest validates the signature on in-band sync'],
]);

function resolveAlias(declaration, lookup) {
  const seen = new Set();
  while (ts.isVariableDeclaration(declaration)) {
    const location = `${declaration.getSourceFile().fileName}:${lineOf(declaration)}`;
    if (!ts.isVarConst(declaration)) {
      throw new ScanError(`Unstable route export at ${location}`);
    }
    if (!ts.isIdentifier(declaration.name)) break;
    seen.add(declaration);
    const value = unwrap(declaration.initializer);
    if (
      !value ||
      !(
        ts.isIdentifier(value) ||
        ts.isPropertyAccessExpression(value) ||
        ts.isElementAccessExpression(value)
      )
    ) {
      break;
    }
    const target = lookup(value).declaration;
    if (!target || seen.has(target)) throw new ScanError(`Unresolved route alias at ${location}`);
    declaration = target;
  }
  return declaration;
}

function isGuardCall(node, request, lookup) {
  if (!node || !ts.isCallExpression(node) || node.questionDotToken) return false;
  if (lookup(node.expression).name !== GUARD || !request || !ts.isIdentifier(request)) return false;
  if (node.arguments.length < 2 || node.arguments.length > 3) return false;
  const [source, route, media] = node.arguments;
  if (!ts.isIdentifier(source) || source.text !== request.text) return false;
  if (!ts.isStringLiteralLike(route) || !route.text.startsWith('/')) return false;
  return !media || (ts.isStringLiteralLike(media) && WRITE_MEDIA_TYPES.has(media.text));
}

function guardedPreflight(call, lookup) {
  const preflight = literalProperties(call.arguments[1]).props?.get('preflight');
  if (!preflight || !ts.isArrowFunction(preflight) || preflight.parameters.length !== 1)
    return false;
  return isGuardCall(preflight.body, preflight.parameters[0].name, lookup);
}

function directGuard(fn, lookup) {
  if (!fn || !ts.isBlock(fn.body)) return false;
  const [first, second] = fn.body.statements;
  if (!first || !ts.isVariableStatement(first)) return false;
  const [binding] = first.declarationList.declarations;
  if (first.declarationList.declarations.length !== 1 || !ts.isVarConst(binding)) return false;
  if (
    !ts.isIdentifier(binding.name) ||
    !isGuardCall(binding.initializer, fn.parameters[0]?.name, lookup)
  ) {
    return false;
  }
  if (!second || !ts.isIfStatement(second) || second.elseStatement) return false;
  const { expression, thenStatement } = second;
  if (!ts.isIdentifier(expression) || expression.text !== binding.name.text) return false;
  const statement =
    ts.isBlock(thenStatement) && thenStatement.statements.length === 1
      ? thenStatement.statements[0]
      : thenStatement;
  return (
    ts.isReturnStatement(statement) &&
    statement.expression &&
    ts.isIdentifier(statement.expression) &&
    statement.expression.text === binding.name.text
  );
}

function classifyHandler(declaration, method, lookup) {
  if (ts.isVariableDeclaration(declaration) && !ts.isIdentifier(declaration.name)) {
    return 'unclassified';
  }
  const fn = methodFunction({ decl: declaration });
  if (fn) {
    if (directGuard(fn, lookup)) return 'guarded';
    return hasSessionWriteEffects(fn, lookup) ? 'unguarded' : 'non-session-write';
  }

  // Only these known factories establish the behavior of the handler they return.
  if (!ts.isVariableDeclaration(declaration)) return 'unclassified';
  const call = unwrap(declaration.initializer);
  if (!call || !ts.isCallExpression(call) || call.questionDotToken) return 'unclassified';
  const binding = lookup(call.expression).name;
  if (binding === MEMBER_ACCEPTANCE)
    return guardedPreflight(call, lookup) ? 'guarded' : 'unguarded';
  if (binding !== DEFINE_ROUTE) return 'unclassified';
  const definedMethod = literalProperties(call.arguments[0]).props?.get('method');
  return definedMethod && ts.isStringLiteralLike(definedMethod) && definedMethod.text === method
    ? 'guarded'
    : 'unclassified';
}

function inspectRouteWrite(file, method, resolver, lookup) {
  const id = `${file}#${method}`;
  if (EXCLUSIONS.has(id)) return null;
  const target = resolver.resolve(file, method);
  if (!target && !resolver.table(file).named.has(method)) return null;
  if (!target?.decl) throw new ScanError(`Unresolved route export: ${id}`);

  const classification = classifyHandler(resolveAlias(target.decl, lookup), method, lookup);
  if (classification === 'non-session-write') return null;
  if (classification === 'guarded') return {};

  const problem =
    classification === 'unclassified'
      ? 'has an unclassified handler export. Export a direct function or use defineRoute.'
      : 'requires defineRoute or guardSessionWrite before effects';
  return { finding: `${target.file}:${lineOf(target.decl)}: ${method} ${file} ${problem}` };
}

function* namedRuntimeReexportSpecifiers(table) {
  let imports;
  for (const entry of table.named.values()) {
    let specifier = entry.from;
    if (entry.local && !table.decls.has(entry.local)) {
      imports ??= importsOf(table.sf);
      specifier = imports.get(entry.local)?.specifier;
    }
    if (specifier) yield specifier;
  }
}

function validateWildcardInputs(root, file, resolver, visited) {
  if (visited.has(file)) return;
  visited.add(file);
  const table = resolver.table(file);
  if (!table) return;

  // A successful method lookup can leave other wildcard sources unvisited.
  for (const specifier of table.stars) {
    if (
      !specifier.startsWith('.') &&
      !specifier.startsWith('@/') &&
      !specifier.startsWith('@interdomestik/')
    ) {
      continue;
    }
    const target = resolveSessionWriteModule(root, file, specifier);
    if (!target) throw new ScanError(`Unresolved wildcard re-export: ${specifier} from ${file}`);
    if (!resolver.table(target)?.sf.statements.length) {
      throw new ScanError(`Empty wildcard input: ${target}`);
    }
    validateWildcardInputs(root, target, resolver, visited);
  }

  // Named re-exports can expose a handler before the resolver sees its module's wildcards.
  for (const specifier of namedRuntimeReexportSpecifiers(table)) {
    const target = resolveSessionWriteModule(root, file, specifier);
    if (target) validateWildcardInputs(root, target, resolver, visited);
  }
}

export function scanSessionWrites(root) {
  if (typeof root !== 'string' || !root.trim()) throw new ScanError('Repository root is required');
  const files = listSourceFiles(root, [APP]).filter(file => /\/route\.[jt]sx?$/u.test(file));
  if (!files.length) throw new ScanError(`No route files found under ${APP}`);
  const parse = createParser(root);
  const resolver = createExportResolver(root, parse, resolveSessionWriteModule);
  const lookup = createRouteBindings(root, resolver);
  const visited = new Set();
  const findings = [];
  let candidates = 0;

  for (const file of files) {
    if (!parse(file)?.statements.length) throw new ScanError(`Empty route input: ${file}`);
    validateWildcardInputs(root, file, resolver, visited);
    for (const method of WRITES) {
      const result = inspectRouteWrite(file, method, resolver, lookup);
      if (!result) continue;
      candidates += 1;
      if (result.finding) findings.push(result.finding);
    }
  }

  if (!candidates) throw new ScanError('No session write exports found');
  return findings;
}

export function runSessionWriteCheck(root, logger = console) {
  try {
    const findings = scanSessionWrites(root);
    if (!findings.length) {
      logger.log('Session write origin check passed.');
      return 0;
    }
    for (const finding of findings) logger.error(finding);
    return 1;
  } catch (error) {
    logger.error(`Session write origin check: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [root, ...rest] = process.argv.slice(2);
  if (rest.length) {
    console.error('Usage: node scripts/ci/session-write-check.mjs <repo-root>');
    process.exitCode = 2;
  } else {
    process.exitCode = runSessionWriteCheck(root && path.resolve(root));
  }
}
