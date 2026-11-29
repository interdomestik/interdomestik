// Splits a shell command line into simple commands (arrays of words) for the agent hooks.
// It is a small lexer, not a shell: it knows quotes, escapes, operators, redirections,
// here-documents and command substitution, which is enough to find the word in command
// position. Substitutions ($(...), `...`, <(...)) are lexed as commands of their own.
// Unterminated quotes or substitutions throw, so a blocking hook fails closed.

import { readBodies, readDelimiter } from './heredoc.mjs';

const OPERATOR_CHARS = new Set([';', '&', '|']);
const SPACE = new Set([' ', '\t', '\r']);
const PLACEHOLDER = '\u0000';
const COMPOUND_KEYWORDS = new Set(['!', '{', 'then', 'do', 'else', 'elif', 'if', 'while', 'until']);
const QUOTING = Object.freeze({
  '\\': 'escape',
  "'": 'singleQuoted',
  '"': 'doubleQuoted',
  '`': 'backtick',
});

class Lexer {
  constructor(src) {
    this.src = src;
    this.segments = [];
  }

  fail(message) {
    throw new Error(`cannot parse command: ${message}`);
  }

  // Lexes from index `start` until the end, or until the unquoted `)` that closes a
  // substitution when `closeParen` is true. Returns the index after the last character read.
  lex(start, closeParen) {
    const state = {
      words: [],
      word: null,
      skipNext: false,
      heredocs: [],
      depth: 0,
      caseDepth: 0,
      casePattern: false,
      caseHeader: false,
    };
    let i = start;
    while (i < this.src.length) {
      const c = this.src[i];
      const next = this.src[i + 1];
      if (c === ')') this.endWord(state); // so a closing `esac)` is counted first
      if (c === ')' && state.depth === 0 && state.caseDepth === 0 && closeParen) {
        this.finish(state);
        return i + 1;
      }
      i = this.step(state, c, next, i);
    }
    if (closeParen) this.fail('unterminated substitution');
    if (state.depth > 0) this.fail('unterminated subshell');
    this.finish(state);
    return i;
  }

  // The end of a command list: a redirection without a target or a here-document without a
  // body is malformed, and a blocking hook fails closed on it.
  finish(state) {
    this.endSegment(state);
    if (state.skipNext) this.fail('redirection without a target');
    if (state.heredocs.length > 0) this.fail('here-document without a body');
  }

  step(state, c, next, i) {
    if (SPACE.has(c)) {
      this.endWord(state);
      return i + 1;
    }
    if (c === '\n') return this.newline(state, i);
    if (c === '#' && state.word === null) return this.skipComment(i);
    const quoting = QUOTING[c];
    if (quoting) return this[quoting](state, i);
    return this.unquoted(state, c, next, i);
  }

  unquoted(state, c, next, i) {
    if (c === '$' && next === '(' && this.src[i + 2] === '(') return this.arithmetic(state, i + 3);
    if (c === '$' && next === '(') return this.substitution(state, i + 2);
    if ((c === '<' || c === '>') && next === '(') return this.substitution(state, i + 2);
    if (c === '<' || c === '>' || (c === '&' && next === '>')) return this.redirect(state, i);
    if (OPERATOR_CHARS.has(c)) return this.operator(state, i);
    if (c === '(' || c === ')') return this.paren(state, c, i);
    this.append(state, c);
    return i + 1;
  }

  append(state, text) {
    state.word = (state.word ?? '') + text;
  }

  endWord(state) {
    if (state.word === null) return;
    if (state.skipNext) state.skipNext = false;
    else {
      // A `case` pattern ends in `)`, which must not close an enclosing substitution.
      const commandPosition = state.words.every(w => COMPOUND_KEYWORDS.has(w));
      if (commandPosition && state.word === 'case') {
        state.caseDepth += 1;
        state.caseHeader = true;
      }
      if (commandPosition && state.word === 'esac') {
        state.caseDepth -= 1;
        state.casePattern = false;
      }
      // `case WORD in` is followed by the first pattern.
      if (state.caseHeader && state.word === 'in') {
        state.caseHeader = false;
        state.casePattern = true;
      }
      state.words.push(state.word);
    }
    state.word = null;
  }

  endSegment(state) {
    this.endWord(state);
    if (state.skipNext) this.fail('redirection without a target');
    if (state.words.length > 0) this.segments.push(state.words);
    state.words = [];
  }

  newline(state, i) {
    this.endSegment(state);
    if (state.heredocs.length === 0) return i + 1;
    const { end, expanding } = readBodies(this.src, i + 1, state.heredocs);
    state.heredocs = [];
    for (const body of expanding) {
      const lexer = new Lexer(body);
      lexer.scanExpansions();
      this.segments.push(...lexer.segments);
    }
    return end;
  }

  skipComment(i) {
    const end = this.src.indexOf('\n', i);
    return end === -1 ? this.src.length : end;
  }

  escape(state, i) {
    if (i + 1 >= this.src.length) return i + 1;
    if (this.src[i + 1] !== '\n') this.append(state, this.src[i + 1]);
    return i + 2;
  }

  singleQuoted(state, i) {
    const end = this.src.indexOf("'", i + 1);
    if (end === -1) this.fail('unterminated single quote');
    this.append(state, this.src.slice(i + 1, end));
    return end + 1;
  }

  doubleQuoted(state, i) {
    let j = i + 1;
    let text = '';
    while (j < this.src.length && this.src[j] !== '"') {
      const c = this.src[j];
      if (c === '\\' && j + 1 < this.src.length) {
        text += this.src[j + 1];
        j += 2;
      } else if (c === '$' && this.src[j + 1] === '(') {
        j = new Lexer(this.src).lexInto(this, j + 2);
        text += PLACEHOLDER;
      } else if (c === '`') {
        j = this.backtickBody(j);
        text += PLACEHOLDER;
      } else {
        text += c;
        j += 1;
      }
    }
    if (j >= this.src.length) this.fail('unterminated double quote');
    this.append(state, text);
    return j + 1;
  }

  // $(( … )): arithmetic, not commands (`1 << 4` is a shift, not a here-document).
  arithmetic(state, start) {
    let depth = 0;
    for (let j = start; j < this.src.length; j += 1) {
      if (this.src[j] === '(') depth += 1;
      else if (this.src[j] === ')' && depth > 0) depth -= 1;
      else if (this.src.startsWith('))', j)) {
        this.append(state, PLACEHOLDER);
        return j + 2;
      }
    }
    return this.fail('unterminated arithmetic expansion');
  }

  // Lexes a substitution with a child lexer on the same source and collects its commands.
  lexInto(parent, start) {
    const end = this.lex(start, true);
    parent.segments.push(...this.segments);
    return end;
  }

  substitution(state, start) {
    const end = new Lexer(this.src).lexInto(this, start);
    this.append(state, PLACEHOLDER);
    return end;
  }

  backtickBody(i) {
    let j = i + 1;
    let inner = '';
    while (j < this.src.length && this.src[j] !== '`') {
      if (this.src[j] === '\\' && j + 1 < this.src.length) {
        inner += this.src[j + 1];
        j += 2;
      } else {
        inner += this.src[j];
        j += 1;
      }
    }
    if (j >= this.src.length) this.fail('unterminated backtick');
    this.segments.push(...splitCommands(inner));
    return j + 1;
  }

  backtick(state, i) {
    const end = this.backtickBody(i);
    this.append(state, PLACEHOLDER);
    return end;
  }

  operator(state, i) {
    let j = i + 1;
    while (j < this.src.length && OPERATOR_CHARS.has(this.src[j])) j += 1;
    const op = this.src.slice(i, j);
    if (state.caseDepth > 0 && state.casePattern && op === '|') {
      this.endWord(state); // `a|b)` separates alternative patterns, not commands
      return j;
    }
    this.endSegment(state);
    if (state.caseDepth > 0 && /^;;?&?$/u.test(op) && op !== ';') state.casePattern = true;
    return j;
  }

  paren(state, c, i) {
    if (c === ')' && state.caseDepth > 0 && state.casePattern) {
      // Inside `case`, the words before `)` are a pattern (or the `case … in` header).
      this.endWord(state);
      state.words = [];
      state.casePattern = false;
      return i + 1;
    }
    // `case x in (a|b) …`: the optional opening parenthesis of a pattern.
    if (c === '(' && state.caseDepth > 0 && state.casePattern) return i + 1;
    this.endSegment(state);
    if (c === '(') state.depth += 1;
    else if (state.depth > 0) state.depth -= 1;
    else this.fail('unmatched )');
    return i + 1;
  }

  redirect(state, i) {
    if (state.word !== null && /^\d+$/u.test(state.word)) state.word = null;
    this.endWord(state);
    if (this.src.startsWith('<<', i) && !this.src.startsWith('<<<', i)) {
      return this.heredocStart(state, i + 2);
    }
    let j = i + 1;
    while (j < this.src.length && '<>&|'.includes(this.src[j])) j += 1;
    // The redirection target (fused as in >&2 or separate as in > file) is the next word.
    state.skipNext = true;
    return j;
  }

  heredocStart(state, start) {
    const { heredoc, end } = readDelimiter(this.src, start);
    state.heredocs.push(heredoc);
    return end;
  }

  // An unquoted here-document body expands $(...) and backticks: lex those as commands.
  scanExpansions() {
    let j = 0;
    while (j < this.src.length) {
      const c = this.src[j];
      if (c === '\\') j += 2;
      else if (c === '$' && this.src[j + 1] === '(') j = new Lexer(this.src).lexInto(this, j + 2);
      else if (c === '`') j = this.backtickBody(j);
      else j += 1;
    }
  }
}

/** @param {string} src @returns {string[][]} simple commands, each an array of words */
export function splitCommands(src) {
  const lexer = new Lexer(src);
  lexer.lex(0, false);
  return lexer.segments;
}
