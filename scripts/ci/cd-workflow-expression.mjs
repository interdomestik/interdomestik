// Evaluates the small GitHub Actions expression subset used by cd.yml job conditions:
// string literals, context paths, calls, !, ==, !=, && and || with parentheses.
const TOKEN = /\s*(?:(&&|\|\||==|!=|!|\(|\)|,)|'([^']*)'|([A-Za-z_][\w-]*(?:\.[\w-]+)*))/uy;

function tokenize(source) {
  const tokens = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < source.length && source.slice(TOKEN.lastIndex).trim() !== '') {
    const match = TOKEN.exec(source);
    if (!match) throw new Error(`Unsupported expression near: ${source.slice(TOKEN.lastIndex)}`);
    if (match[1] !== undefined) tokens.push({ op: match[1] });
    else if (match[2] !== undefined) tokens.push({ value: match[2] });
    else tokens.push({ path: match[3] });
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
  const lookup = path =>
    path.split('.').reduce((value, key) => (value === undefined ? undefined : value[key]), context);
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
    if (token?.value !== undefined) return token.value;
    if (token?.path === undefined) throw new Error(`Unexpected token in: ${source}`);
    if (peek() !== '(') return lookup(token.path);
    index += 1;
    const args = [];
    while (peek() !== ')') {
      args.push(disjunction());
      if (peek() === ',') index += 1;
    }
    take(')');
    return lookup(token.path)(...args);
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
