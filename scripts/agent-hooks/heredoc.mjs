// Here-documents and arithmetic for the agent-hook lexer (shell-words.mjs): the delimiter word after << or <<-,
// and the bodies that follow the next newline. A body whose delimiter is unquoted expands
// $(...) and backticks, so the lexer scans that body for commands; a quoted one is literal.

const SPACE = new Set([' ', '\t', '\r']);
const DELIMITER_END = '\n;&|<>()';

function fail(message) {
  throw new Error(`cannot parse command: ${message}`);
}

// In double quotes a backslash escapes only $ ` " \ and newline; elsewhere it stays.
function doubleQuotedPart(src, start) {
  let j = start + 1;
  let text = '';
  while (j < src.length && src[j] !== '"') {
    if (src[j] === '\\' && '$`"\\\n'.includes(src[j + 1] ?? '')) j += 1;
    text += src[j] ?? '';
    j += 1;
  }
  if (j >= src.length) fail('unterminated quote in a here-document delimiter');
  return { text, end: j + 1 };
}

// One piece of a delimiter: a quoted run or one (possibly escaped) character.
function delimiterPart(src, j) {
  const c = src[j];
  if (c === '"') return doubleQuotedPart(src, j);
  if (c === "'") {
    const end = src.indexOf(c, j + 1);
    if (end === -1) fail('unterminated quote in a here-document delimiter');
    return { text: src.slice(j + 1, end), end: end + 1 };
  }
  const k = c === '\\' ? j + 1 : j;
  return { text: src[k] ?? '', end: k + 1 };
}

/**
 * Reads the delimiter after `<<` (start is the index after it).
 * @returns {{ heredoc: { delimiter: string, stripTabs: boolean, quoted: boolean }, end: number }}
 */
export function readDelimiter(src, start) {
  let j = start;
  const stripTabs = src[j] === '-';
  if (stripTabs) j += 1;
  while (j < src.length && SPACE.has(src[j])) j += 1;
  const wordStart = j;
  let delimiter = '';
  while (j < src.length && !SPACE.has(src[j]) && !DELIMITER_END.includes(src[j])) {
    const part = delimiterPart(src, j);
    delimiter += part.text;
    j = part.end;
  }
  if (delimiter === '') fail('here-document without a delimiter');
  const quoted = /["'\\]/u.test(src.slice(wordStart, j));
  return { heredoc: { delimiter, stripTabs, quoted }, end: j };
}

/**
 * Skips the bodies of the pending here-documents from `start` (the index after the newline).
 * @returns {{ end: number, expanding: string[] }} the index after the last delimiter line, and
 *   the text of each body whose delimiter is unquoted
 */
export function readBodies(src, start, heredocs) {
  let j = start;
  const expanding = [];
  for (const heredoc of heredocs) {
    const body = readBody(src, j, heredoc);
    if (!heredoc.quoted) expanding.push(body.text);
    j = body.end;
  }
  return { end: Math.min(j, src.length), expanding };
}

// One body: the lines up to the delimiter line (leading tabs stripped for <<-).
function readBody(src, start, { delimiter, stripTabs }) {
  const lines = [];
  let j = start;
  while (j < src.length) {
    const lineEnd = src.indexOf('\n', j);
    const end = lineEnd === -1 ? src.length : lineEnd;
    const line = src.slice(j, end);
    if ((stripTabs ? line.replace(/^\t+/u, '') : line) === delimiter) {
      return { text: lines.join('\n'), end: end + 1 };
    }
    lines.push(line);
    j = end + 1;
  }
  return fail(`here-document "${delimiter}" is not closed`);
}

/**
 * The index of the `))` that closes an arithmetic expansion whose text starts at `start`
 * (after `$((`). Inner parentheses nest; a quote is skipped whole.
 */
export function arithmeticEnd(src, start) {
  let depth = 0;
  for (let j = start; j < src.length; j += 1) {
    const c = src[j];
    if (c === "'" || c === '"') {
      const close = src.indexOf(c, j + 1);
      if (close === -1) break;
      j = close;
    } else if (c === '(') depth += 1;
    else if (c === ')' && depth > 0) depth -= 1;
    else if (c === ')') {
      if (src[j + 1] !== ')') fail('unmatched ) in an arithmetic expansion');
      return j;
    }
  }
  return fail('unterminated arithmetic expansion');
}
