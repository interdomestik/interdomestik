// Project string catalogues onto keys proven by the action's resolved call sites. An unknown
// argument, untracked use or possible mutation keeps the whole declaration in the binding.
import ts from 'typescript';

import {
  bindingMutations,
  byCodeUnit,
  lexicalBindings,
  syntaxDigest,
  uniqueImport,
  unwrap,
} from './ast.mjs';

const isString = node => node && ts.isStringLiteralLike(node);
const nameOf = node =>
  ts.isIdentifier(node) || isString(node) || ts.isNumericLiteral(node) ? node.text : null;

function plainProperties(object) {
  if (!object || !ts.isObjectLiteralExpression(object)) return null;
  const entries = new Map();
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) && !ts.isShorthandPropertyAssignment(property))
      return null;
    const name = nameOf(property.name);
    if (name === null || name === '__proto__' || entries.has(name)) return null;
    entries.set(name, property);
  }
  return entries;
}

const propertyValue = property => property?.initializer ?? property?.name;

function catalogueOf(decl) {
  if (!ts.isVariableDeclaration(decl) || !ts.isVarConst(decl) || !ts.isIdentifier(decl.name))
    return null;
  if (!ts.isSourceFile(decl.parent.parent.parent)) return null;
  const properties = plainProperties(unwrap(decl.initializer));
  return properties && [...properties.values()].every(p => isString(p.initializer))
    ? properties
    : null;
}

function functionOf(decl) {
  if (ts.isFunctionDeclaration(decl)) return decl;
  const init = unwrap(ts.isVariableDeclaration(decl) ? decl.initializer : undefined);
  return init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) ? init : null;
}

function keyUse(reference) {
  const parent = reference.parent;
  if (ts.isElementAccessExpression(parent) && parent.expression === reference)
    return parent.argumentExpression;
  if (!ts.isCallExpression(parent) || parent.arguments[0] !== reference) return null;
  const method = parent.expression;
  if (!ts.isPropertyAccessExpression(method) || method.name.text !== 'hasOwn') return null;
  const owner = method.expression;
  if (!ts.isIdentifier(owner) || owner.text !== 'Object') return null;
  if (lexicalBindings(owner).length || uniqueImport(owner.getSourceFile(), owner.text)) return null;
  return parent.arguments[1];
}

function parameterKeys(decl, calls, path, resolve) {
  const sites = calls.get(decl.parent);
  if (!sites?.size || sites.has(null) || decl.dotDotDotToken) return null;
  const index = decl.parent.parameters.indexOf(decl);
  const keys = new Set();
  for (const site of sites) {
    if (site.arguments.some(ts.isSpreadElement)) return null;
    const values = resolve(site.arguments[index], path);
    if (!values) return null;
    for (const key of values) keys.add(key);
  }
  return [...keys];
}

function keysAt(expression, calls) {
  let remaining = 64;
  function resolve(node, path = []) {
    if (remaining-- <= 0) return null;
    const value = unwrap(node);
    if (!value) return null;
    if (isString(value) && !path.length) return [value.text];
    if (ts.isPropertyAccessExpression(value))
      return resolve(value.expression, [value.name.text, ...path]);
    if (ts.isObjectLiteralExpression(value) && path.length) {
      const property = plainProperties(value)?.get(path[0]);
      return resolve(propertyValue(property), path.slice(1));
    }
    if (!ts.isIdentifier(value)) return null;
    const [decl, duplicate] = lexicalBindings(value);
    if (!decl || duplicate || !decl.name || !ts.isIdentifier(decl.name)) return null;
    if (bindingMutations(value, decl).length) return null;
    if (ts.isVariableDeclaration(decl) && ts.isVarConst(decl))
      return resolve(decl.initializer, path);
    return ts.isParameter(decl) ? parameterKeys(decl, calls, path, resolve) : null;
  }
  return resolve(expression);
}

export function trackCatalogueUses(root) {
  const calls = new Map();
  // An exported action can receive arguments from outside the scanned call sites.
  const rootFunction = functionOf(root);
  if (rootFunction) calls.set(rootFunction, new Set([null]));
  const catalogues = new Map();
  return {
    // A function used as a value may be called with arguments outside the resolved sites.
    record(file, decl, reference, local) {
      const fn = functionOf(decl);
      if (fn) {
        const parent = reference.parent;
        const sites = calls.get(fn) ?? new Set();
        sites.add(parent.expression === reference && ts.isCallExpression(parent) ? parent : null);
        calls.set(fn, sites);
      }
      if (catalogues.has(decl)) {
        const entry = catalogues.get(decl);
        entry.uses.push(local ? keyUse(reference) : null);
        return true;
      }
      const properties = local && catalogueOf(decl);
      if (!properties) return false;
      const key = bindingMutations(reference, decl).length ? null : keyUse(reference);
      catalogues.set(decl, { file, properties, uses: [key] });
      return true;
    },
    bindings() {
      return [...catalogues].map(([decl, { file, properties, uses }]) => {
        const keys = uses.map(use => use && keysAt(use, calls));
        const digest = keys.every(Boolean)
          ? [...new Set(keys.flat())].sort(byCodeUnit).map(key => {
              const property = properties.get(key);
              return [key, property ? syntaxDigest(property) : null];
            })
          : syntaxDigest(decl);
        return JSON.stringify([file, decl.name.getText(), digest]);
      });
    },
  };
}
