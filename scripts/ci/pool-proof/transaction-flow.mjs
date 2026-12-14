import ts from 'typescript';

export function add(map, from, to) {
  if (!from || !to) return false;
  if (!map.has(from)) map.set(from, new Set());
  const set = map.get(from);
  if (set.has(to)) return false;
  set.add(to);
  return true;
}

// Connect call sites to the actual callback bindings, including values carried
// through other functions and returned by fixture helpers.
export function followCalls({ calls, key, trustedContext, returns, origins, links }) {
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
  propagate(origins, links, listeners);
}

function propagate(origins, links, listeners) {
  const seenCallbacks = new Map();
  function transfer(from, value) {
    let changed = false;
    if (typeof value !== 'string') {
      for (const listener of listeners.get(from) ?? []) {
        if (add(seenCallbacks, listener, value)) {
          listener(value);
          changed = true;
        }
      }
    }
    for (const next of links.get(from) ?? []) {
      if (add(origins, next, value)) changed = true;
    }
    return changed;
  }

  // A newly reached callback can itself introduce more data edges.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [from, values] of origins) {
      for (const value of values) {
        if (transfer(from, value)) changed = true;
      }
    }
  }
}
