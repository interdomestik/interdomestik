// Lexer state of one command list for shell-words.mjs, with the `case … esac` tracking that
// keeps a pattern's `)` from closing an enclosing substitution.

const COMPOUND_KEYWORDS = new Set(['!', '{', 'then', 'do', 'else', 'elif', 'if', 'while', 'until']);

export function newLexState() {
  return {
    words: [],
    word: null,
    skipNext: false,
    heredocs: [],
    depth: 0,
    caseDepth: 0,
    casePattern: false,
    caseHeader: false,
  };
}

// Called with each word as it ends, before it is added to state.words.
export function trackCaseWord(state, word) {
  const commandPosition = state.words.every(w => COMPOUND_KEYWORDS.has(w));
  if (commandPosition && word === 'case') {
    state.caseDepth += 1;
    state.caseHeader = true;
  }
  if (commandPosition && word === 'esac') {
    state.caseDepth -= 1;
    state.casePattern = false;
  }
  // `case WORD in` is followed by the first pattern.
  if (state.caseHeader && word === 'in') {
    state.caseHeader = false;
    state.casePattern = true;
  }
}
