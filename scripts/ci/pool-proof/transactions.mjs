import ts from 'typescript';

// Flow nodes are lexical bindings or expression sites, never spelling alone.
// Function values use the same graph as clients. Forwarding work through a
// helper therefore transfers the backing handle to every reachable callback.
export function checkCapabilities({ checker, fixtures, location, errors, walk }) {
  const origins = new Map(),
    links = new Map(),
    calls = [],
    sinks = [];
  const symbol = node => {
    if (!node) return;
    const ref = checker.getSymbolAtLocation(node);
    return ref && ref.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(ref) : ref;
  };
  function key(node) {
    if (!node) return;
    if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) return symbol(node) ?? node;
    if (
      ts.isAwaitExpression(node) ||
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    )
      return key(node.expression);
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
        if (['peer', 'admin', 'owner', 'dbAdmin'].includes(prop))
          origin(field.name, location(field) + ' ' + prop);
        else if (prop === 'dbRls' && /database|\/db['"]/u.test(expr.getText()))
          origin(field.name, 'kernel');
        else {
          const property = checker.getTypeAtLocation(expr).getProperty(prop);
          if (property) add(links, property, key(field.name));
        }
      }
    } else link(expr, name);
  }
  const returns = new Map();
  for (const syntax of fixtures)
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
      if (
        ts.isPropertyAccessExpression(node) &&
        ['peer', 'admin', 'owner', 'dbAdmin'].includes(node.name.text)
      )
        origin(node, location(node) + ' ' + node.name.text);
      if (
        ts.isIdentifier(node) &&
        node.text === 'dbRls' &&
        symbol(node)?.declarations?.some(d =>
          d.getSourceFile().fileName.endsWith('/database/src/db.ts')
        )
      )
        origin(node, 'kernel');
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
      const declarations = ref?.declarations ?? [];
      const target = declarations.find(
        d => ts.isFunctionLike(d) && !fixtures.includes(d.getSourceFile())
      );
      const index =
        target?.parameters.findIndex(p =>
          /^(?:Readonly<)?(?:TenantTransaction|PaymentPortTransaction|DatabaseTransaction)\b/u.test(
            p.type?.getText() ?? ''
          )
        ) ?? -1;
      if (
        (index >= 0 && !target.getSourceFile().fileName.includes('/database/src/')) ||
        ['recordSaleInTx', 'admitPersonEntries'].includes(name)
      )
        sinks.push({ node, name, argument: args[Math.max(0, index)] });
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
    if (
      ['withTenantAuthority', 'withTenantContext'].includes(name) &&
      (ref?.declarations?.some(d => d.getSourceFile().fileName.includes('/database/src/')) ||
        ref?.declarations?.some(d =>
          ts
            .findAncestor(d, ts.isVariableDeclaration)
            ?.initializer?.getText()
            .includes('tenant-authority-context')
        ))
    ) {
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
  for (const { node, name, argument } of sinks) {
    const found = [...(origins.get(key(argument)) ?? [])].filter(v => typeof v === 'string');
    if (found.length !== 1 || found[0] !== 'kernel')
      errors.push(
        location(node) +
          ' ' +
          name +
          ' requires observed transaction, got ' +
          (found.join(', ') || 'unresolved')
      );
  }
}
