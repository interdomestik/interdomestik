// Evaluates the small GitHub Actions expression subset used by cd.yml job conditions:
// string and number literals, true/false/null, context paths, calls, !, ==, !=, && and ||
// with parentheses. Strict: anything else throws, never evaluates to undefined or false.
const TOKEN =
  /\s*(?:(&&|\|\||==|!=|!|\(|\)|,)|'([^']*)'|(-?\d+(?:\.\d+)?(?![\w.]))|([A-Za-z_][\w-]*(?:\.[\w-]+)*))/uy;
const LITERALS = new Map([
  ['true', true],
  ['false', false],
  ['null', null],
]);

function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length && source.slice(TOKEN.lastIndex).trim() !== '') {
    const match = TOKEN.exec(source);
    if (!match) throw new Error(`Unsupported expression near: ${source.slice(TOKEN.lastIndex)}`);
    if (match[1] !== undefined) tokens.push({ op: match[1] });
    else if (match[2] !== undefined) tokens.push({ value: match[2] });
    else if (match[3] !== undefined) tokens.push({ value: Number(match[3]) });
    else if (LITERALS.has(match[4])) tokens.push({ value: LITERALS.get(match[4]) });
    else tokens.push({ path: match[4] });
  }
  return tokens;
}

export function evaluateExpression(source, context) {
  const tokens = tokenize(source);
  let index = 0;
  const peek = () => tokens[index]?.op;
  const take = op => {
    if (peek() !== op) throw new Error(`Expected ${op} in: ${source}`);
    index += 1;
  };
  const lookup = path => {
    let value = context;
    for (const key of path.split('.')) {
      if (value === null || typeof value !== 'object' || !Object.hasOwn(value, key)) {
        throw new Error(`Unknown context path ${path} in: ${source}`);
      }
      value = value[key];
    }
    return value;
  };
  function primary() {
    if (peek() === '!') {
      index += 1;
      return !primary();
    }
    if (peek() === '(') {
      index += 1;
      const value = disjunction();
      take(')');
      return value;
    }
    const token = tokens[index];
    index += 1;
    if (token && 'value' in token) return token.value;
    if (token?.path === undefined) throw new Error(`Unexpected token in: ${source}`);
    if (peek() !== '(') return lookup(token.path);
    index += 1;
    const call = lookup(token.path);
    if (typeof call !== 'function') throw new Error(`${token.path} is not a function in: ${source}`);
    const args = [];
    if (peek() !== ')') {
      args.push(disjunction());
      while (peek() === ',') {
        index += 1;
        args.push(disjunction());
      }
    }
    take(')');
    return call(...args);
  }
  function comparison() {
    let left = primary();
    while (peek() === '==' || peek() === '!=') {
      const negate = tokens[index].op === '!=';
      index += 1;
      left = (left === primary()) !== negate;
    }
    return left;
  }
  function conjunction() {
    let left = comparison();
    while (peek() === '&&') {
      index += 1;
      const right = comparison();
      left = left && right;
    }
    return left;
  }
  function disjunction() {
    let left = conjunction();
    while (peek() === '||') {
      index += 1;
      const right = conjunction();
      left = left || right;
    }
    return left;
  }
  const result = disjunction();
  if (index !== tokens.length) throw new Error(`Trailing tokens in: ${source}`);
  return result;
}
