import { byCodeUnit, fail } from './errors.mjs';

const MAX_DEPTH = 6;
const WHITESPACE = /[ \t\r\n]/u;
const STRING = /"(?:[^"\\\u0000-\u001f]|\\["\\/bfnrt]|\\u[0-9a-fA-F]{4})*"/uy;
const INTEGER = /-?(?:0|[1-9][0-9]*)(?![0-9.eE])/uy;

// Strict JSON: no duplicate keys, no __proto__, integers only, bounded depth. Objects are
// null-prototype. `JSON.parse` silently keeps the last duplicate, so it cannot authenticate input.
export function parseStrict(text, label = 'JSON') {
  let at = 0;
  const bad = () => fail(`${label}_JSON_INVALID`);
  const skip = () => {
    while (at < text.length && WHITESPACE.test(text[at])) at += 1;
  };
  const token = expression => {
    expression.lastIndex = at;
    const match = expression.exec(text);
    if (!match) bad();
    at += match[0].length;
    return match[0];
  };
  const literal = (word, value) => {
    if (!text.startsWith(word, at)) bad();
    at += word.length;
    return value;
  };
  const list = (close, item) => {
    at += 1;
    skip();
    if (text[at] === close) {
      at += 1;
      return;
    }
    for (;;) {
      skip();
      item();
      skip();
      if (text[at] === ',') at += 1;
      else if (text[at] === close) break;
      else bad();
    }
    at += 1;
  };
  const value = depth => {
    if (depth > MAX_DEPTH) bad();
    skip();
    const c = text[at];
    if (c === '{') {
      const out = Object.create(null);
      list('}', () => {
        if (text[at] !== '"') bad();
        const key = JSON.parse(token(STRING));
        if (key === '__proto__' || Object.hasOwn(out, key)) bad();
        skip();
        if (text[at] !== ':') bad();
        at += 1;
        out[key] = value(depth + 1);
      });
      return out;
    }
    if (c === '[') {
      const out = [];
      list(']', () => out.push(value(depth + 1)));
      return out;
    }
    if (c === '"') return JSON.parse(token(STRING));
    if (c === 't') return literal('true', true);
    if (c === 'f') return literal('false', false);
    if (c === 'n') return literal('null', null);
    const number = Number(token(INTEGER));
    if (!Number.isSafeInteger(number)) bad();
    return number;
  };
  const parsed = value(0);
  skip();
  if (at !== text.length) bad();
  return parsed;
}

export function parseBytes(raw, label, limit = 16_384) {
  if (!Buffer.isBuffer(raw) || raw.length === 0 || raw.length > limit)
    fail(`${label}_MISSING_OR_SIZE`);
  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    fail(`${label}_JSON_INVALID`);
  }
  const value = parseStrict(text, label);
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    fail(`${label}_SHAPE_INVALID`);
  return value;
}

// Canonical form: sorted keys, no whitespace. Journal entries are stored canonically so that their
// hashes are a pure function of their content.
export function canonical(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string')
    return JSON.stringify(value);
  if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (typeof value === 'object')
    return `{${Object.keys(value)
      .sort(byCodeUnit)
      .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  return fail('CANONICAL_UNSUPPORTED');
}
