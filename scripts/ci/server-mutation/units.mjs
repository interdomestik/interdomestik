// CHK-04 units (design §6.1): runtime value exports of 'use server' modules (re-exports followed),
// function-level 'use server' directives, and every exported HTTP method of an app route.
import ts from 'typescript';

import {
  directiveOf,
  functionName,
  hasDefaultModifier,
  hasExportModifier,
  importsOf,
  isAppRoute,
  isTestFile,
  isTypeDeclaration,
  isUseServerModule,
  lexicalBindings,
  sha256,
  resolveModule,
  shortHash,
  syntaxDigest,
  topLevelDeclarations,
  uniqueImport,
  unwrap,
  byCodeUnit,
} from './ast.mjs';
import { trackCatalogueUses } from './binding-catalogue.mjs';
import { ROUTE_METHODS } from './registry.mjs';

function addExportDeclaration(statement, named, types, stars) {
  const from = statement.moduleSpecifier?.text;
  if (!statement.exportClause) {
    if (from && !statement.isTypeOnly) stars.push(from);
    return;
  }
  if (!ts.isNamedExports(statement.exportClause)) {
    if (!statement.isTypeOnly) named.set(statement.exportClause.name.text, { decl: statement });
    return;
  }
  for (const element of statement.exportClause.elements) {
    const local = (element.propertyName ?? element.name).text;
    if (statement.isTypeOnly || element.isTypeOnly) types.add(element.name.text);
    else named.set(element.name.text, from ? { from, name: local } : { local });
  }
}

function addExportedDeclaration(statement, named, decls) {
  if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) return;
  if (hasDefaultModifier(statement)) named.set('default', { decl: statement });
  else if (ts.isVariableStatement(statement)) {
    for (const [name, decl] of decls)
      if (decl.parent?.parent === statement) named.set(name, { decl });
  } else if (statement.name) named.set(statement.name.text, { decl: statement });
}

function addExportedType(statement, types, localTypes) {
  if (hasDefaultModifier(statement)) types.add('default');
  else if (statement.name) types.add(statement.name.text);
  else
    for (const [name, decl] of localTypes) if (decl.parent?.parent === statement) types.add(name);
}

// Export table of one module: name -> { local } | { from, name } | { decl }, plus `export *` sources.
function exportTable(sf) {
  const named = new Map();
  const types = new Set();
  const stars = [];
  const decls = topLevelDeclarations(sf);
  const localTypes = topLevelDeclarations(sf, { types: true });
  for (const statement of sf.statements) {
    if (ts.isExportDeclaration(statement)) addExportDeclaration(statement, named, types, stars);
    else if (ts.isExportAssignment(statement) && !statement.isExportEquals)
      named.set('default', { decl: statement });
    else if (hasExportModifier(statement) && isTypeDeclaration(statement))
      addExportedType(statement, types, localTypes);
    else if (hasExportModifier(statement)) addExportedDeclaration(statement, named, decls);
  }
  return { named, stars, decls, types, localTypes, imports: importsOf(sf) };
}

export function createExportResolver(root, parse, resolveSource = resolveModule) {
  const tables = new Map();
  const modules = new Map();
  const exports = new Map();
  function source(file, specifier) {
    const key = JSON.stringify([file, specifier]);
    if (!modules.has(key)) modules.set(key, resolveSource(root, file, specifier));
    return modules.get(key);
  }
  const table = file => {
    if (!tables.has(file)) {
      const sf = parse(file);
      tables.set(file, sf ? { sf, ...exportTable(sf) } : null);
    }
    return tables.get(file);
  };
  // Resolves to a value binding, an external/unresolved candidate, or a type-only export.
  function resolve(file, name, seen = new Set()) {
    const key = `${file}#${name}`;
    const t = table(file);
    if (!t || seen.has(key)) return null;
    const trail = new Set([...seen, key]);
    const entry = t.named.get(name);
    if (entry?.decl) return { file, decl: entry.decl };
    if (entry?.from) return follow(file, entry.from, entry.name, trail) ?? { unresolved: true };
    if (entry?.local) return resolveLocal(file, t, entry.local, trail) ?? { unresolved: true };
    if (name === 'default') return t.types.has(name) ? { typeOnly: true } : null;
    const hits = t.stars.map(star => follow(file, star, name, trail)).filter(Boolean);
    const runtime = hits.filter(hit => !hit.typeOnly);
    const [hit] = runtime;
    if (runtime.some(other => other.file !== hit.file || other.decl !== hit.decl))
      return { unresolved: true };
    return hit ?? (hits.length || t.types.has(name) ? { typeOnly: true } : null);
  }
  function follow(file, specifier, name, seen) {
    const target = source(file, specifier);
    return target ? resolve(target, name, seen) : { external: `${specifier}#${name}` };
  }
  function resolveLocal(file, t, local, seen) {
    const decl = t.decls.get(local);
    if (decl) return { file, decl };
    const imported = t.imports.has(local) && uniqueImport(t.sf, local);
    if (imported) return follow(file, imported.specifier, imported.imported, seen);
    return t.localTypes.has(local) ? { typeOnly: true } : null;
  }
  // Every value export name of a module, `export *` enumerated.
  function names(file, seen = new Set()) {
    const t = table(file);
    if (!t || seen.has(file)) return [];
    seen.add(file);
    const out = new Set();
    for (const name of t.named.keys()) out.add(name);
    for (const star of t.stars) {
      const target = source(file, star);
      if (target)
        for (const name of names(target, seen)) {
          if (name !== 'default') out.add(name);
        }
      else out.add(`*:${star}`);
    }
    return [...out].sort(byCodeUnit);
  }
  return {
    resolve(file, name) {
      const key = JSON.stringify([file, name]);
      if (!exports.has(key)) exports.set(key, resolve(file, name));
      return exports.get(key);
    },
    source,
    names,
    table,
  };
}

function followsImportedDeclaration(decl, followFunctions) {
  let expression;
  if (ts.isVariableDeclaration(decl)) expression = decl.initializer;
  else if (ts.isExportAssignment(decl)) expression = decl.expression;
  const init = unwrap(expression);
  // A declaration forwarding an imported value is still part of the resolved binding.
  return (
    Boolean(init && (ts.isIdentifier(init) || ts.isPropertyAccessExpression(init))) ||
    (followFunctions &&
      (ts.isFunctionDeclaration(decl) ||
        Boolean(init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)))))
  );
}

// A declaration's own syntax plus the repository bindings it uses. Resolve barrel exports to
// the defining file, so the same public name cannot hide a different implementation.
export function implementationBinding(
  resolver,
  target,
  { localBindings, followFunctions = false } = {}
) {
  if (!target?.decl) return null;
  const bindings = new Set();
  const seen = new Set([target.decl]);
  const catalogues = followFunctions ? trackCatalogueUses(target.decl) : null;
  function record(file, decl, walk, use, local = true) {
    if (catalogues?.record(file, decl, use, local)) return;
    if (seen.has(decl)) return;
    seen.add(decl);
    bindings.add(JSON.stringify([file, decl.name?.getText(), syntaxDigest(decl)]));
    if (walk) visit(decl, file);
  }
  function recordImport(node, file, imported) {
    const source = resolver.source(file, imported.specifier);
    const namespaceMember =
      imported.imported === '*' && ts.isPropertyAccessExpression(node.parent)
        ? node.parent.name.text
        : null;
    const name = namespaceMember ?? imported.imported;
    const hit = source && resolver.resolve(source, name);
    bindings.add(JSON.stringify([node.text, source ?? imported.specifier, name]));
    if (hit?.decl)
      record(
        hit.file,
        hit.decl,
        followsImportedDeclaration(hit.decl, followFunctions),
        namespaceMember ? node.parent : node,
        false
      );
  }
  function reference(node, file) {
    const { parent } = node;
    if (parent.name === node && !ts.isShorthandPropertyAssignment(parent)) return;
    const locals = localBindings?.(node) ?? (followFunctions ? lexicalBindings(node) : []);
    if (locals.length) {
      for (const local of locals) record(file, local, true, node);
      return;
    }
    const table = resolver.table(file);
    const decl = table?.decls.get(node.text);
    if (decl) record(file, decl, true, node);
    else {
      const imported = table?.imports.get(node.text);
      if (imported) recordImport(node, file, imported);
    }
  }
  function visit(node, file) {
    if (ts.isTypeNode(node)) return;
    if (ts.isIdentifier(node)) reference(node, file);
    else node.forEachChild(child => visit(child, file));
  }
  visit(target.decl, target.file);
  for (const binding of catalogues?.bindings() ?? []) bindings.add(binding);
  return sha256(
    JSON.stringify([
      target.file,
      target.decl.name?.getText(),
      syntaxDigest(target.decl),
      [...bindings].sort(byCodeUnit),
    ])
  );
}

function actionUnits(resolver, file) {
  return resolver
    .names(file)
    .map(name => ({ id: `${file}#${name}`, file, name, target: resolver.resolve(file, name) }))
    .filter(unit => !unit.target?.typeOnly);
}

function routeUnits(resolver, file) {
  return ROUTE_METHODS.map(method => ({
    id: `${file}#${method}`,
    file,
    method,
    target: resolver.resolve(file, method),
  })).filter(unit => unit.target && !unit.target.typeOnly);
}

const isInlineServerFunction = node =>
  ts.isFunctionLike(node) &&
  node.body &&
  ts.isBlock(node.body) &&
  directiveOf(node.body).includes('use server');

function inlineUnits(sf, file) {
  const out = [];
  sf.forEachChild(function visit(node) {
    if (isInlineServerFunction(node))
      out.push({
        id: `${file}#${functionName(node)}#${shortHash(node.body.getText())}`,
        file,
        node,
      });
    node.forEachChild(visit);
  });
  return out;
}

export function collectUnits({ root, files, parse }) {
  const resolver = createExportResolver(root, parse);
  const actions = [];
  const inline = [];
  const routes = [];
  for (const file of files) {
    if (!file.startsWith('apps/web/src/') || isTestFile(file)) continue;
    const sf = parse(file);
    if (isUseServerModule(sf)) actions.push(...actionUnits(resolver, file));
    if (isAppRoute(file)) routes.push(...routeUnits(resolver, file));
    inline.push(...inlineUnits(sf, file));
  }
  return { actions, inline, routes, resolver };
}
