import { join, relative } from 'node:path';
import ts from 'typescript';
import { selectedControls } from './controls.mjs';

const recipient = 'packages/database/test/wp11-verified-recipient-rls.test.ts';
const contact = 'packages/database/test/office-agent-contact-readbacks.test-support.ts';
const fixtureHandles = new Set(['peer', 'admin', 'owner', 'dbAdmin']);
// Negative controls intentionally omit context or the contact row policy.
// They prove denial only. Moving or losing an assertion requires reclassification.
const noContext = new Map([
  [recipient + ':83', 'captureVerifiedRecipientInTx'],
  [recipient + ':84', 'authorizeVerifiedRecipientInTx'],
  [contact + ':96', 'contactRequestInboxCondition'],
]);
function isDenial(node, name, location, target, checker) {
  if (noContext.get(location(node)) !== name) return false;
  const transaction = ts.findAncestor(
    node,
    n =>
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'transaction'
  );
  const assertion = node.parent.parent;
  if (!transaction || node.arguments[0]?.getText() !== 'tx') return false;
  if (location(transaction) === contact + ':82')
    return (
      target === 'packages/domain-communications/src/notifications/contact-audience.ts' &&
      transaction.expression.expression.getText() === 'adminDb' &&
      transaction.getText().includes('assert.equal(policy?.active, false,') &&
      transaction.getText().includes('assert.deepEqual(acknowledged, [])')
    );
  const expected = ts.isCallExpression(assertion) && assertion.arguments[1];
  const refusal = expected && checker.getSymbolAtLocation(expected)?.valueDeclaration?.initializer;
  return (
    target === 'packages/domain-communications/src/recipient-locale.ts' &&
    location(transaction) === recipient + ':66' &&
    transaction.expression.expression.getText() === 'drizzle(runtime, { schema })' &&
    ts.isAwaitExpression(node.parent) &&
    ts.isCallExpression(assertion) &&
    assertion.expression.getText() === 'assert.deepEqual' &&
    assertion.arguments[0] === node.parent &&
    expected?.getText() === 'missing' &&
    refusal?.getText() === "{ ok: false, code: 'recipient_missing' }"
  );
}

function isCapability(type, database, seen = new Set()) {
  if (!type || seen.has(type)) return false;
  seen.add(type);
  for (const symbol of [type.aliasSymbol, type.getSymbol()]) {
    for (const declaration of symbol?.declarations ?? []) {
      const file = declaration.getSourceFile().fileName;
      if (
        file.startsWith(database + '/') &&
        ts.isTypeAliasDeclaration(declaration) &&
        /(?:Tx|Transaction|TransactionSql|PoolSql)$/u.test(symbol.name)
      )
        return true;
      if (file.includes('/drizzle-orm/') && ['PgTransaction', 'PgDatabase'].includes(symbol.name))
        return true;
      if (file.includes('/postgres/') && ['Sql', 'TransactionSql'].includes(symbol.name))
        return true;
    }
  }
  const check = child => isCapability(child, database, seen);
  if (type.isUnionOrIntersection()) return type.types.some(check);
  if (type.objectFlags & ts.ObjectFlags.Mapped) return type.aliasTypeArguments?.some(check);
  if (type.objectFlags & ts.ObjectFlags.ClassOrInterface) return type.getBaseTypes()?.some(check);
  if (type.target && type.target !== type) return check(type.target);
  return false;
}

function unwrapped(node) {
  while (
    node &&
    (ts.isAwaitExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node))
  )
    node = node.expression;
  return node;
}

// Flow nodes are lexical bindings or expression sites, never spelling alone.
// Function values use the same graph as clients. Forwarding work through a
// helper therefore transfers the backing handle to every reachable callback.
export function checkCapabilities({
  checker,
  fixtures,
  location,
  errors,
  walk,
  loadedModule,
  base,
}) {
  const database = join(base, 'packages/database/src');
  const declared = (ref, name, path) =>
    ref?.name === name &&
    ref.declarations?.some(d => d.getSourceFile().fileName === join(database, path));
  const origins = new Map(),
    links = new Map(),
    calls = [],
    sinks = [];
  const resolveAlias = ref =>
    ref && ref.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ref) : ref;
  function bindingExport(field) {
    const pattern = field.parent;
    const owner = pattern.parent;
    let expr;
    if (ts.isBindingElement(owner) && ts.isArrayBindingPattern(owner.parent)) {
      const all = unwrapped(owner.parent.parent.initializer);
      if (!all || !ts.isCallExpression(all) || all.expression.getText() !== 'Promise.all') return;
      expr = all.arguments[0]?.elements?.[owner.parent.elements.indexOf(owner)];
    } else expr = owner.initializer;
    const source = expr && loadedModule(unwrapped(expr));
    const module = source && checker.getSymbolAtLocation(source);
    if (!module) return;
    const prop = (field.propertyName ?? field.name).text;
    return resolveAlias(checker.getExportsOfModule(module).find(item => item.name === prop));
  }
  const symbol = node => {
    if (!node) return;
    const ref = resolveAlias(checker.getSymbolAtLocation(node));
    const declaration = ref?.valueDeclaration;
    return declaration && ts.isBindingElement(declaration)
      ? (bindingExport(declaration) ?? ref)
      : ref;
  };
  function key(node) {
    node = unwrapped(node);
    if (!node) return;
    // The same fixture property symbol is shared across many unrelated calls.
    // Preserve the actual producer site when a callback receives f.peer.
    if (ts.isPropertyAccessExpression(node) && fixtureHandles.has(node.name.text)) return node;
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return symbol(node) ?? node;
    return node;
  }
  function add(map, from, to) {
    if (!from || !to) return false;
    if (!map.has(from)) map.set(from, new Set());
    const set = map.get(from);
    if (set.has(to)) return false;
    set.add(to);
    return true;
  }
  const origin = (node, value) => add(origins, key(node), value);
  const link = (from, to) => add(links, key(from), key(to));
  const seenCallbacks = new Map();
  function bind(name, expr) {
    if (!name || !expr) return;
    if (ts.isObjectBindingPattern(name)) {
      for (const field of name.elements) {
        const prop = (field.propertyName ?? field.name).text;
        if (fixtureHandles.has(prop)) origin(field.name, location(field) + ' ' + prop);
        else {
          const property = checker.getTypeAtLocation(expr).getProperty(prop);
          if (property) add(links, property, key(field.name));
        }
      }
    } else link(expr, name);
  }
  const returns = new Map();
  const flow = new Set(fixtures);
  const trustedContext = ref =>
    declared(ref, 'withTenantAuthority', 'tenant-authority-context.ts') ||
    declared(ref, 'withTenantContext', 'tenant.ts');
  for (const syntax of flow)
    walk(syntax, node => {
      if (ts.isFunctionLike(node) && node.body) {
        origin(node.name ?? node, node);
        returns.set(node, {});
        if (!ts.isBlock(node.body)) add(links, key(node.body), returns.get(node));
      }
      if (ts.isReturnStatement(node) && node.expression) {
        const fn = ts.findAncestor(node, ts.isFunctionLike);
        if (fn) add(links, key(node.expression), returns.get(fn));
      }
      if (ts.isVariableDeclaration(node)) bind(node.name, node.initializer);
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken)
        bind(node.left, node.right);
      if (ts.isPropertyAssignment(node)) link(node.initializer, node.name);
      if (ts.isShorthandPropertyAssignment(node))
        add(links, checker.getShorthandAssignmentValueSymbol(node), key(node.name));
      if (ts.isConditionalExpression(node)) {
        link(node.whenTrue, node);
        link(node.whenFalse, node);
      }
      if (ts.isPropertyAccessExpression(node) && fixtureHandles.has(node.name.text))
        origin(node, location(node) + ' ' + node.name.text);
      if (ts.isIdentifier(node) && declared(symbol(node), 'dbRls', 'db.ts')) origin(node, 'kernel');
      if (!ts.isCallExpression(node)) return;
      const ref = symbol(node.expression);
      const name =
        ref?.name && ref.name !== 'unknown'
          ? ref.name
          : (node.expression.name?.text ?? node.expression.text);
      const args = node.arguments;
      if (['postgres', 'openDisposableClient', 'createPool', 'connect'].includes(name))
        origin(node, location(node) + ' ' + name);
      if (name === 'drizzle') {
        link(args[0], node);
        if (!args[0]) origin(node, location(node) + ' unbound ORM');
      }
      const declaration = ref?.valueDeclaration;
      // Follow database callback adapters to the actual authority call. The
      // adapter's name or parameter type alone cannot establish an origin.
      if (
        declaration &&
        ts.isFunctionDeclaration(declaration) &&
        declaration.body &&
        declaration.getSourceFile().fileName.startsWith(database + '/') &&
        !trustedContext(ref) &&
        declaration.parameters.some(p => p.type && ts.isFunctionTypeNode(p.type))
      )
        flow.add(declaration);
      if (
        ts.isSourceFile(syntax) &&
        declaration &&
        !declaration.getSourceFile().isDeclarationFile &&
        !fixtures.includes(declaration.getSourceFile())
      ) {
        const callable = checker.getTypeOfSymbolAtLocation(ref, declaration);
        for (const signature of callable.getCallSignatures()) {
          signature.parameters.forEach((p, index) => {
            if (
              isCapability(
                checker.getTypeOfSymbolAtLocation(p, p.valueDeclaration ?? declaration),
                database
              )
            )
              sinks.push({
                node,
                name,
                argument: args[index],
                target: relative(base, declaration.getSourceFile().fileName),
              });
          });
        }
      }
      calls.push({ node, name, args, ref });
    });
  const observed = {};
  add(origins, observed, 'kernel');
  const listeners = new Map();
  function listen(binding, fn) {
    if (!listeners.has(binding)) listeners.set(binding, []);
    listeners.get(binding).push(fn);
  }
  function invoke(value, actuals, output) {
    if (!value) return;
    listen(key(value), fn => {
      if (typeof fn === 'string' || !fn.parameters) return;
      fn.parameters.forEach((p, i) => add(links, actuals[i], key(p.name)));
      add(links, returns.get(fn), output);
    });
  }
  for (const { node, name, args, ref } of calls) {
    if (trustedContext(ref)) {
      invoke(args[1], [observed], key(node));
    } else if (
      ['transaction', 'begin', 'savepoint'].includes(name) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      invoke(
        args[name === 'transaction' ? 0 : args.length - 1],
        [key(node.expression.expression)],
        key(node)
      );
    } else invoke(node.expression, args.map(key), key(node));
  }
  // Recompute until neither a function target nor a data origin can add a new edge.
  let changed = true;

  while (changed) {
    changed = false;
    for (const [from, values] of origins) {
      for (const value of values) {
        if (typeof value !== 'string')
          for (const listener of listeners.get(from) ?? []) {
            if (add(seenCallbacks, listener, value)) {
              listener(value);
              changed = true;
            }
          }
        for (const next of links.get(from) ?? []) if (add(origins, next, value)) changed = true;
      }
    }
  }
  const denials = [],
    controls = [];
  const files = new Set(fixtures.map(source => relative(base, source.fileName)));
  const outstanding = selectedControls(files);
  for (const { node, name, argument, target } of sinks) {
    const site = location(node);
    const control = outstanding.get(site);
    if (control?.target === target && control.name === name) {
      controls.push(site + ' ' + name + ' (' + control.purpose + ')');
      outstanding.delete(site);
      continue;
    }
    if (isDenial(node, name, location, target, checker) && !denials.includes(site + ' ' + name)) {
      denials.push(site + ' ' + name);
      continue;
    }
    const found = [...(origins.get(key(argument)) ?? [])].filter(v => typeof v === 'string');
    if (found.length !== 1 || found[0] !== 'kernel')
      errors.push(
        site +
          ' ' +
          name +
          ' requires observed transaction, got ' +
          (found.join(', ') || 'unresolved')
      );
  }
  for (const [site, item] of outstanding)
    errors.push(site + ' missing fixture control ' + item.name);
  for (const [site, name] of noContext)
    if (files.has(site.split(':')[0]) && !denials.includes(site + ' ' + name))
      errors.push(site + ' missing no-context denial ' + name);
  return { denials: denials.sort(), controls };
}
