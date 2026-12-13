// Shared, syntax-only helpers of the server-mutation checks (WP-02 part 1, design §6).
// Everything here reads a source tree on disk; nothing imports or runs the scanned code.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export class ScanError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ScanError';
  }
}

export const sha256 = text => createHash('sha256').update(text).digest('hex');
export const shortHash = text => sha256(text).slice(0, 12);
const SKIP_DIRS = new Set(['node_modules', '.next', 'dist', '.turbo', 'coverage']);
// TypeScript and JavaScript sources alike: a server action can be written in either.
const SOURCE_RE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/u;
export const isAppRoute = rel =>
  /^apps\/web\/src\/app\/(?:.*\/)?route\.(?:ts|tsx|js|jsx)$/u.test(rel);

// The default sort order (UTF-16 code units), written out.
export const byCodeUnit = (a, b) => Number(a > b) - Number(a < b);

function requireRelative(rel) {
  if (/^(?:[a-z]:|[/\\])/iu.test(rel)) {
    throw new ScanError('Scan path must be repository-relative');
  }
}

function normalizeRelative(rel) {
  requireRelative(rel);
  const normalized = path.normalize(rel);
  if (normalized === '..' || normalized.startsWith('..' + path.sep)) {
    throw new ScanError('Scan path is outside the repository');
  }
  return normalized;
}

function realPathIfPresent(absolute) {
  try {
    return fs.realpathSync(absolute);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw new ScanError(`Cannot resolve scan path (${error.code ?? 'unknown error'})`);
  }
}

function canonicalRoot(root) {
  const absolute = path.resolve(root);
  return realPathIfPresent(absolute) ?? absolute;
}

export function confinedPath(root, rel) {
  const normalized = normalizeRelative(rel);
  const absolute = path.resolve(root, normalized);
  const real = realPathIfPresent(absolute);
  if (real === null) {
    // A missing leaf can still have an ancestor symlink that leaves the tree.
    if (normalized !== '.') confinedPath(root, path.dirname(normalized));
    return null;
  }
  const relative = path.relative(root, real);
  if (relative.startsWith('..' + path.sep) || relative === '..' || path.isAbsolute(relative)) {
    throw new ScanError('Scan path resolves outside the repository');
  }
  return real;
}

export function listSourceFiles(root, prefixes) {
  const repo = canonicalRoot(root);
  const out = [];
  const walk = (rel, routesOnly = false) => {
    const abs = confinedPath(repo, rel);
    if (abs === null) return;
    for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      const excluded = routesOnly || SKIP_DIRS.has(entry.name);
      if (excluded && !child.startsWith('apps/web/src/app/')) continue;
      if (entry.isSymbolicLink()) confinedPath(repo, child);
      if (entry.isDirectory()) walk(child, excluded);
      else if (
        isAppRoute(child) ||
        (!excluded && SOURCE_RE.test(entry.name) && !entry.name.endsWith('.d.ts'))
      )
        out.push(child);
    }
  };
  for (const prefix of prefixes) walk(prefix);
  return out.sort(byCodeUnit);
}

export function scanRoots(root) {
  const repo = canonicalRoot(root);
  const roots = ['apps/web/src'];
  const packages = confinedPath(repo, 'packages');
  if (packages !== null) {
    for (const name of fs.readdirSync(packages).sort(byCodeUnit)) {
      const source = `packages/${name}/src`;
      if (confinedPath(repo, source) !== null) roots.push(source);
    }
  }
  return roots;
}

// Tests and test support; e2e route handlers under app/ are production code and stay scanned.
const TEST_RE =
  /(\.test\.|\.spec\.|test-support|test-helpers|\.fixtures?\.|\/test\/|\/tests\/|\/__tests__\/|\/testing\/|\/fixtures\/)/u;
export const isTestFile = rel => !isAppRoute(rel) && TEST_RE.test(rel);

function scriptKind(rel) {
  if (rel.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (rel.endsWith('.jsx')) return ts.ScriptKind.JSX;
  return /\.[mc]?js$/u.test(rel) ? ts.ScriptKind.JS : ts.ScriptKind.TS;
}

export function createParser(root) {
  const repo = canonicalRoot(root);
  const cache = new Map();
  return function parse(rel) {
    if (cache.has(rel)) return cache.get(rel);
    const abs = confinedPath(repo, rel);
    if (abs === null) return null;
    const text = fs.readFileSync(abs, 'utf8');
    const kind = scriptKind(rel);
    const sf = ts.createSourceFile(rel, text, ts.ScriptTarget.Latest, true, kind);
    if (sf.parseDiagnostics?.length) {
      const first = sf.parseDiagnostics[0];
      throw new ScanError(
        `syntax error in ${rel}: ${ts.flattenDiagnosticMessageText(first.messageText, ' ')}`
      );
    }
    cache.set(rel, sf);
    return sf;
  };
}

export const lineOf = node =>
  node.getSourceFile().getLineAndCharacterOfPosition(node.getStart()).line + 1;
export const textOf = node => node.getText().replace(/\s+/gu, ' ');

// Hash syntax without comments or formatting. Keep literal text and token boundaries intact.
export function syntaxDigest(node) {
  const tokens = [];
  function visit(child) {
    if (ts.isJSDoc(child)) return;
    const children = child.getChildren();
    if (children.length) children.forEach(visit);
    else if (child.kind !== ts.SyntaxKind.SyntaxList) tokens.push([child.kind, child.getText()]);
  }
  visit(node);
  return sha256(JSON.stringify(tokens));
}

export function directiveOf(body) {
  const out = [];
  for (const statement of body?.statements ?? []) {
    if (!ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) break;
    out.push(statement.expression.text);
  }
  return out;
}

export const isUseServerModule = sf => directiveOf(sf).includes('use server');
export const isUseClientModule = sf => directiveOf(sf).includes('use client');

export function unwrap(node) {
  let current = node;
  while (
    current &&
    (ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isNonNullExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isAwaitExpression(current))
  )
    current = current.expression;
  return current;
}

const EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
  '',
];
function firstExisting(root, base, extensions) {
  normalizeRelative(base);
  for (const ext of extensions) {
    const rel = path.posix.normalize(base + ext);
    const abs = confinedPath(root, rel);
    if (abs !== null && fs.statSync(abs).isFile()) return rel;
  }
  return null;
}

// Resolves a module specifier to a repo-relative source path: relative, `@/` (apps/web/src) and
// `@interdomestik/<pkg>[/sub]` through the package's `exports`. Anything else is external (null).
export function resolveModule(root, fromRel, specifier, extensions = EXTENSIONS) {
  requireRelative(specifier);
  if (specifier.startsWith('.')) {
    normalizeRelative(fromRel);
    const base = path.posix.join(path.posix.dirname(fromRel), specifier);
    return firstExisting(canonicalRoot(root), base, extensions);
  }
  if (specifier.startsWith('@/')) {
    const target = specifier.slice(2);
    requireRelative(target);
    return firstExisting(canonicalRoot(root), `apps/web/src/${target}`, extensions);
  }
  const match = /^@interdomestik\/([^/]+)(\/.*)?$/u.exec(specifier);
  if (!match) return null;
  const repo = canonicalRoot(root);
  const name = match[1];
  if (name === '.' || name === '..') throw new ScanError('Invalid scanner package name');
  const pkgJson = confinedPath(repo, `packages/${name}/package.json`);
  if (pkgJson === null) return null;
  const exportsMap = JSON.parse(fs.readFileSync(pkgJson, 'utf8')).exports ?? {};
  const key = `.${match[2] ?? ''}`;
  const target = typeof exportsMap[key] === 'string' ? exportsMap[key] : exportsMap[key]?.default;
  if (typeof target !== 'string') return null;
  normalizeRelative(target);
  return firstExisting(
    repo,
    path.posix.join('packages', name, target.replace(/\.(ts|tsx|js)$/u, '')),
    extensions
  );
}

function bindingsOf(clause, specifier) {
  const entries = [];
  if (clause.name) entries.push([clause.name.text, { specifier, imported: 'default' }]);
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamespaceImport(bindings))
    entries.push([bindings.name.text, { specifier, imported: '*' }]);
  if (bindings && ts.isNamedImports(bindings))
    for (const element of bindings.elements.filter(e => !e.isTypeOnly))
      entries.push([
        element.name.text,
        { specifier, imported: (element.propertyName ?? element.name).text },
      ]);
  return entries;
}

// Local import bindings of a file: local name -> { specifier, imported } (imported 'default' / '*').
export function importsOf(sf) {
  const map = new Map();
  for (const statement of sf.statements) {
    const clause = ts.isImportDeclaration(statement) && statement.importClause;
    if (!clause || clause.isTypeOnly) continue;
    for (const [name, binding] of bindingsOf(clause, statement.moduleSpecifier.text))
      map.set(name, binding);
  }
  return map;
}

// Top-level declarations by name (functions, classes, variables incl. destructured, types).
export function topLevelDeclarations(sf, { types = false } = {}) {
  const map = new Map();
  const bind = (name, node) => {
    const prior = map.get(name);
    if (!prior || (ts.isFunctionDeclaration(prior) && !prior.body)) map.set(name, node);
  };
  const bindPattern = (nameNode, decl) => {
    if (ts.isIdentifier(nameNode)) return bind(nameNode.text, decl);
    for (const element of nameNode.elements ?? [])
      if (!ts.isOmittedExpression(element)) bindPattern(element.name, decl);
  };
  for (const statement of sf.statements) {
    if (types !== isTypeDeclaration(statement)) continue;
    if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement)) && statement.name)
      bind(statement.name.text, statement);
    else if (ts.isVariableStatement(statement))
      for (const decl of statement.declarationList.declarations) bindPattern(decl.name, decl);
    else if (statement.name && (types || ts.isEnumDeclaration(statement)))
      bind(statement.name.text, statement);
  }
  return map;
}

function bindsName(pattern, name) {
  if (ts.isIdentifier(pattern)) return pattern.text === name;
  return pattern.elements.some(
    element => !ts.isOmittedExpression(element) && bindsName(element.name, name)
  );
}

// The closest syntactic value binding. Check lexical declarations before trusting a file import.
export function lexicalBindings(identifier) {
  const name = identifier.text;
  for (let scope = identifier.parent; scope; scope = scope.parent) {
    if (ts.isSourceFile(scope)) return localDeclarations(scope, name);
    const declarations = [];
    if (ts.isFunctionLike(scope)) {
      declarations.push(...scope.parameters.filter(param => bindsName(param.name, name)));
      if (ts.isFunctionExpression(scope) && scope.name?.text === name) declarations.push(scope);
    } else if (ts.isCatchClause(scope)) {
      const decl = scope.variableDeclaration;
      if (decl && bindsName(decl.name, name)) declarations.push(decl);
    } else if (scope.initializer && ts.isVariableDeclarationList(scope.initializer)) {
      declarations.push(
        ...scope.initializer.declarations.filter(decl => bindsName(decl.name, name))
      );
    } else {
      const statements = ts.isCaseBlock(scope)
        ? scope.clauses.flatMap(clause => [...clause.statements])
        : ts.isBlock(scope) || ts.isModuleBlock(scope)
          ? scope.statements
          : [];
      for (const statement of statements) {
        if (ts.isVariableStatement(statement))
          declarations.push(
            ...statement.declarationList.declarations.filter(decl => bindsName(decl.name, name))
          );
        else if (!isTypeDeclaration(statement) && statement.name?.text === name)
          declarations.push(statement);
      }
    }
    if (declarations.length) return declarations;
  }
  return [];
}

export function unshadowedImport(identifier) {
  return lexicalBindings(identifier).length
    ? undefined
    : uniqueImport(identifier.getSourceFile(), identifier.text);
}

const MUTATING_METHODS = new Set([
  'copyWithin',
  'fill',
  'pop',
  'push',
  'reverse',
  'shift',
  'sort',
  'splice',
  'unshift',
]);
const OBJECT_MUTATORS = new Set([
  'assign',
  'defineProperty',
  'defineProperties',
  'deleteProperty',
  'set',
  'setPrototypeOf',
]);
const sourceEffects = new WeakMap();

function effectTargets(expression) {
  const value = unwrap(expression);
  if (!value) return [];
  if (ts.isIdentifier(value)) return [value];
  if (ts.isPropertyAccessExpression(value) || ts.isElementAccessExpression(value))
    return effectTargets(value.expression);
  if (ts.isObjectLiteralExpression(value))
    return value.properties.flatMap(property =>
      effectTargets(property.initializer ?? property.expression ?? property.name)
    );
  if (ts.isArrayLiteralExpression(value)) return value.elements.flatMap(effectTargets);
  if (ts.isSpreadElement(value)) return effectTargets(value.expression);
  return [];
}

function mutationTarget(node) {
  if (ts.isBinaryExpression(node)) {
    const { kind } = node.operatorToken;
    if (kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment)
      return node.left;
  }
  if (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) {
    if (
      node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken
    )
      return node.operand;
  }
  if (ts.isDeleteExpression(node)) return node.expression;
  if (ts.isForInStatement(node) || ts.isForOfStatement(node)) return node.initializer;
  if (!ts.isCallExpression(node)) return null;
  const callee = unwrap(node.expression);
  if (ts.isPropertyAccessExpression(callee) || ts.isElementAccessExpression(callee)) {
    const member = ts.isPropertyAccessExpression(callee)
      ? callee.name
      : unwrap(callee.argumentExpression);
    if (member && MUTATING_METHODS.has(member.text)) return callee.expression;
    const owner = unwrap(callee.expression);
    if (
      member &&
      ts.isIdentifier(owner) &&
      ['Object', 'Reflect'].includes(owner.text) &&
      OBJECT_MUTATORS.has(member.text)
    )
      return node.arguments[0];
  }
  return null;
}

function effectsOf(sf) {
  if (sourceEffects.has(sf)) return sourceEffects.get(sf);
  const entries = new Map();
  const add = (reference, entry) => {
    const values = entries.get(reference.text) ?? [];
    values.push({ reference, ...entry });
    entries.set(reference.text, values);
  };
  sf.forEachChild(function visit(node) {
    for (const reference of effectTargets(mutationTarget(node))) add(reference, { effect: node });
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const init = unwrap(node.initializer);
      if (
        init &&
        (ts.isIdentifier(init) ||
          ts.isPropertyAccessExpression(init) ||
          ts.isElementAccessExpression(init))
      )
        for (const reference of effectTargets(init)) add(reference, { alias: node });
    }
    node.forEachChild(visit);
  });
  sourceEffects.set(sf, entries);
  return entries;
}

// Include possible effects in closures and through simple aliases. Source order alone cannot
// prove whether a closure or loop ran before a use.
export function bindingMutations(identifier, declaration = lexicalBindings(identifier)[0]) {
  const entries = effectsOf(identifier.getSourceFile());
  const seen = new Set();
  const effects = new Set();
  function collect(name, decl) {
    const key = decl ?? name;
    if (seen.has(key)) return;
    seen.add(key);
    for (const { reference, alias, effect } of entries.get(name) ?? []) {
      if (lexicalBindings(reference)[0] !== decl) continue;
      if (alias) collect(alias.name.text, alias);
      else effects.add(effect);
    }
  }
  collect(identifier.text, declaration);
  return [...effects];
}

// Count bindings before resolving them: the generic AST maps keep only one name in recovery ASTs.
export function localDeclarations(sf, name) {
  const matches = [];
  for (const statement of sf.statements) {
    if (ts.isVariableStatement(statement))
      for (const decl of statement.declarationList.declarations) {
        if (bindsName(decl.name, name)) matches.push(decl);
      }
    else if (
      !isTypeDeclaration(statement) &&
      !ts.isImportEqualsDeclaration(statement) &&
      statement.name?.text === name
    )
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

export function importCount(sf, name) {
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

export function uniqueImport(sf, name) {
  return localDeclarations(sf, name).length === 0 && importCount(sf, name) === 1
    ? importsOf(sf).get(name)
    : undefined;
}

export function reviewedDeclaration(sf, name, digest) {
  if (!sf || importCount(sf, name)) return null;
  const declarations = localDeclarations(sf, name);
  const [decl] = declarations;
  if (declarations.length !== 1) return null;
  if (ts.isVariableDeclaration(decl) && !ts.isVarConst(decl)) return null;
  return syntaxDigest(decl) === digest ? decl : null;
}

export const isTypeDeclaration = node =>
  Boolean(
    node &&
    (ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword))
  );

export const hasExportModifier = node =>
  Boolean(node.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword));
export const hasDefaultModifier = node =>
  Boolean(node.modifiers?.some(m => m.kind === ts.SyntaxKind.DefaultKeyword));

export function functionName(node) {
  for (let current = node; current; current = current.parent) {
    if ((ts.isFunctionDeclaration(current) || ts.isMethodDeclaration(current)) && current.name)
      return current.name.getText();
    if (
      (ts.isArrowFunction(current) || ts.isFunctionExpression(current)) &&
      ts.isVariableDeclaration(current.parent)
    )
      return current.parent.name.getText();
  }
  return '<module>';
}
