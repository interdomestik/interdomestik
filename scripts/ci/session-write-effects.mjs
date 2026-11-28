import ts from 'typescript';

import { importsOf, resolveModule, unwrap } from './server-mutation/ast.mjs';

const WEB = 'apps/web/src/';
const EXTENSIONS = [
  '',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '/index.ts',
  '/index.tsx',
  '/index.js',
  '/index.jsx',
];
export const MEMBER_ACCEPTANCE = `${WEB}lib/privacy/require-member-acceptance#withMemberAcceptance`;
const ATTESTATION = `${WEB}app/api/health/attestation-core`;
const ATTESTATION_ENTRY = `${ATTESTATION}#handleRuntimeAttestation`;
const SESSION_READS = new Set([
  `${WEB}lib/auth#auth.api.getSession`,
  `${WEB}lib/auth.core#auth.api.getSession`,
  `${WEB}lib/auth.server#getCachedSession`,
  `${WEB}components/shell/session#getSessionSafe`,
  `${WEB}lib/tenant-authority.server#authorizeSessionTenant`,
  `${WEB}lib/privacy/require-member-acceptance#resolveMemberAcceptanceForRequest`,
]);
const READ_ONLY = new Set([
  `${WEB}lib/rate-limit.core#enforceRateLimit`, // Registration tombstone limits before identity.
  `${WEB}lib/roles.core#isSuperAdmin`,
  `${WEB}features/health/health.service#resolveBuildMetadata`,
  '@interdomestik/database/runtime-authority-observation#observeTenantClientAuthority', // Read-only DB transaction.
  'next/server#NextResponse.json',
  'next/server#NextResponse',
  'Response.json',
  'Response',
  'Promise',
  'Promise.race',
  'Number',
  'Object.keys',
  'JSON.parse',
  'setTimeout',
  'clearTimeout',
  'Error',
]);
const ATTESTATION_CALLS = new Set([
  'request.text',
  'request.headers.get',
  'CHALLENGE.test',
  'deps.getSession',
  'deps.observe',
  'deps.commitSha',
  'deps.now',
  'deps.now().toISOString',
  'readChallenge(request).catch',
  'Promise.race([work, timeout]).finally',
  'resolve',
  'reject',
]);

const stripExtension = source => source.replace(/(?:\/index)?\.[jt]sx?$/u, '');

export function resolveSessionWriteModule(root, from, specifier) {
  return resolveModule(root, from, specifier, EXTENSIONS);
}

function expressionPath(node) {
  if (ts.isIdentifier(node)) return [node.text];
  if (ts.isPropertyAccessExpression(node)) {
    const parent = expressionPath(node.expression);
    if (parent) return [...parent, node.name.text];
  }
  if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) {
    const parent = expressionPath(node.expression);
    if (parent) return [...parent, node.argumentExpression.text];
  }
  return null;
}

function scopeDeclaration(expression, name) {
  // Use the pinned TypeScript binder's lexical scopes without type-checking the source tree.
  const key = ts.escapeLeadingUnderscores(name);
  for (let scope = expression.parent; scope; scope = scope.parent) {
    const declaration = scope.locals?.get(key)?.declarations?.[0];
    if (declaration) return declaration;
  }
  return undefined;
}

function isImport(declaration) {
  return (
    ts.isImportSpecifier(declaration) ||
    ts.isNamespaceImport(declaration) ||
    ts.isImportClause(declaration)
  );
}

function aliasInitializer(declaration) {
  const keys = [];
  let binding = declaration;
  while (ts.isBindingElement(binding)) {
    if (
      binding.dotDotDotToken ||
      binding.initializer ||
      !ts.isObjectBindingPattern(binding.parent)
    ) {
      return null;
    }
    const key = binding.propertyName ?? binding.name;
    if (!ts.isIdentifier(key) && !ts.isStringLiteralLike(key)) return null;
    keys.unshift(key.text);
    binding = binding.parent.parent;
  }
  if (!ts.isVariableDeclaration(binding) || !ts.isVarConst(binding)) return null;
  const value = unwrap(binding.initializer);
  return value ? { value, keys } : null;
}

export function createRouteBindings(root, resolver) {
  const sources = new Map();
  function importedBinding(source, imported, members) {
    const { specifier } = imported;
    const parts = imported.imported === '*' ? members : [imported.imported, ...members];
    const [value, ...properties] = parts;
    const resolved = resolveSessionWriteModule(root, source.fileName, specifier);
    if (resolved?.startsWith(WEB) && value) {
      const target = resolver.resolve(resolved, value);
      const module = stripExtension(target?.file ?? resolved);
      const declared = target?.decl?.name;
      const symbol = declared && ts.isIdentifier(declared) ? declared.text : value;
      return {
        name: `${module}#${[symbol, ...properties].join('.')}`,
        declaration: properties.length ? undefined : target?.decl,
      };
    }
    const module = specifier.startsWith('@/') ? `${WEB}${specifier.slice(2)}` : specifier;
    return { name: `${module}#${parts.join('.')}` };
  }

  function lookupLocalAlias(declaration, source, members, seen) {
    if (seen.has(declaration)) return null;
    const alias = aliasInitializer(declaration);
    if (!alias) return null;
    seen.add(declaration);

    const { value, keys } = alias;
    const path = [...keys, ...members];
    if (expressionPath(value)) return lookup(value, path, seen);
    if (!ts.isCallExpression(value) || value.expression.kind !== ts.SyntaxKind.ImportKeyword)
      return null;

    const [specifier] = value.arguments;
    if (!specifier || !ts.isStringLiteralLike(specifier)) return null;
    return importedBinding(source, { imported: '*', specifier: specifier.text }, path);
  }

  function lookup(expression, extraMembers = [], seen = new Set()) {
    const parts = expression && expressionPath(expression);
    if (!parts) return {};
    const source = expression.getSourceFile();
    if (!sources.has(source)) {
      ts.bindSourceFile(source, {});
      sources.set(source, importsOf(source));
    }
    const [name, ...members] = [...parts, ...extraMembers];
    const local = scopeDeclaration(expression, name);
    if (local && !isImport(local)) {
      return (
        lookupLocalAlias(local, source, members, seen) ?? {
          declaration: members.length ? undefined : local,
        }
      );
    }
    const imported = sources.get(source).get(name);
    if (imported) return importedBinding(source, imported, members);
    return { name: [name, ...members].join('.') };
  }
  return lookup;
}

function hasFunctionBody(declaration) {
  if (ts.isFunctionDeclaration(declaration)) return Boolean(declaration.body);
  if (!ts.isVariableDeclaration(declaration)) return false;
  const value = unwrap(declaration.initializer);
  return Boolean(value && (ts.isArrowFunction(value) || ts.isFunctionExpression(value)));
}

export function hasSessionWriteEffects(handler, lookup) {
  const visited = new Set();
  const result = { session: false, mutation: false };

  function call(node) {
    const binding = lookup(node.expression);
    if (binding.name === MEMBER_ACCEPTANCE) {
      result.session = true;
      result.mutation = true;
      return;
    }
    if (SESSION_READS.has(binding.name)) {
      result.session = true;
      return;
    }
    if (READ_ONLY.has(binding.name)) return;
    if (binding.name === 'Date' && ts.isNewExpression(node)) return;
    if (binding.name === 'process.env.DB_RLS_ROLE.trim') return;
    if (binding.name === ATTESTATION_ENTRY) inspectObservation(node.arguments?.[1]);
    if (
      binding.declaration &&
      (hasFunctionBody(binding.declaration) || ts.isVariableDeclaration(binding.declaration))
    ) {
      visit(binding.declaration);
      return;
    }
    if (
      stripExtension(node.getSourceFile().fileName) === ATTESTATION &&
      ATTESTATION_CALLS.has(node.expression.getText())
    )
      return;
    result.mutation = true;
  }

  // The attestation reader takes injected dependencies. Inspect those functions at the caller.
  function inspectObservation(dependencies) {
    if (!dependencies || !ts.isObjectLiteralExpression(dependencies)) {
      result.mutation = true;
      return;
    }
    for (const property of dependencies.properties) {
      if (!ts.isPropertyAssignment(property) || ts.isComputedPropertyName(property.name)) {
        result.mutation = true;
        continue;
      }
      const callback = unwrap(property.initializer);
      if (ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) {
        visit(callback);
        continue;
      }
      const target = lookup(callback).declaration;
      if (target && hasFunctionBody(target)) visit(target);
      else result.mutation = true;
    }
  }

  function visit(node) {
    if (visited.has(node) || (result.session && result.mutation)) return;
    visited.add(node);
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) call(node);
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      !ts.isIdentifier(node.left)
    )
      result.mutation = true;
    node.forEachChild(visit);
  }

  visit(handler);
  return result.session && result.mutation;
}
