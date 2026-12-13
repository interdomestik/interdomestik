import ts from 'typescript';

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

export const isTypeDeclaration = node =>
  Boolean(
    node &&
    (ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      node.modifiers?.some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword))
  );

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

function scopeStatements(scope) {
  if (ts.isCaseBlock(scope)) return scope.clauses.flatMap(clause => [...clause.statements]);
  if (ts.isBlock(scope) || ts.isModuleBlock(scope)) return scope.statements;
  return [];
}

function statementBindings(statements, name) {
  const declarations = [];
  for (const statement of statements) {
    if (ts.isVariableStatement(statement))
      declarations.push(
        ...statement.declarationList.declarations.filter(decl => bindsName(decl.name, name))
      );
    else if (!isTypeDeclaration(statement) && statement.name?.text === name)
      declarations.push(statement);
  }
  return declarations;
}

function scopeBindings(scope, name) {
  if (ts.isFunctionLike(scope)) {
    const declarations = scope.parameters.filter(param => bindsName(param.name, name));
    if (ts.isFunctionExpression(scope) && scope.name?.text === name) declarations.push(scope);
    return declarations;
  }
  if (ts.isCatchClause(scope)) {
    const decl = scope.variableDeclaration;
    return decl && bindsName(decl.name, name) ? [decl] : [];
  }
  if (scope.initializer && ts.isVariableDeclarationList(scope.initializer))
    return scope.initializer.declarations.filter(decl => bindsName(decl.name, name));
  return statementBindings(scopeStatements(scope), name);
}

// The closest syntactic value binding. Check lexical declarations before trusting a file import.
export function lexicalBindings(identifier) {
  const name = identifier.text;
  for (let scope = identifier.parent; scope; scope = scope.parent) {
    if (ts.isSourceFile(scope)) return localDeclarations(scope, name);
    const declarations = scopeBindings(scope, name);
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

function callMutationTarget(node) {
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
  return ts.isCallExpression(node) ? callMutationTarget(node) : null;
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
