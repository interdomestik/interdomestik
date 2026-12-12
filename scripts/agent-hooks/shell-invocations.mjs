// Finds the program each simple command runs, behind assignments, wrappers and package runners.
// `bash -c`, `sh -c`, `eval` and `npx -c` scripts are analysed as commands of their own.
import { splitCommands } from './shell-words.mjs';

const ASSIGNMENT = /^[A-Za-z_]\w*=/u;
const KEYWORDS = new Set(['!', '{', '}', 'then', 'do', 'else', 'elif', 'if', 'while', 'until']);
// Wrapper -> its options that take a value. `positional` wrappers also take one operand first.
const SUDO_VALUES = ['-u', '-g', '-C', '-h', '-p', '-U', '-r', '-t', '-D', '-T'].concat(
  '--user --group --close-from --host --prompt --other-user --role --type --chdir --command-timeout'.split(' '),
);
const WRAPPERS = new Map([
  ['env', { values: ['-u', '-C', '-P', '--unset', '--chdir'] }],
  ['command', { values: [] }],
  ['builtin', { values: [] }],
  ['exec', { values: ['-a'] }],
  ['time', { values: ['-o', '-f'] }],
  ['nohup', { values: [] }],
  ['sudo', { values: SUDO_VALUES }],
  ['doas', { values: ['-u', '-C'] }],
  ['nice', { values: ['-n'] }],
  ['stdbuf', { values: ['-i', '-o', '-e'] }],
  ['caffeinate', { values: ['-t', '-w'] }],
  ['xargs', { values: '-I -J -L -n -P -R -S -s -d -E -a'.split(' ') }],
  ['timeout', { values: ['-s', '-k', '--signal', '--kill-after'], positional: true }],
]);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const SHELL_VALUE_OPTIONS = new Set(['--rcfile', '--init-file']);
const PACKAGE_MANAGERS = new Set(['pnpm', 'npm', 'yarn', 'bun']);
const PM_VALUE_OPTIONS = new Set(['--filter', '-F', '-C', '--dir', '--prefix', '--workspace']);
// npm's -w names a workspace; pnpm's -w (--workspace-root) takes no value.
const pmValueOption = (base, word) => PM_VALUE_OPTIONS.has(word) || (base === 'npm' && word === '-w');
const PM_RUNNERS = new Set(['exec', 'dlx', 'x']);

// The program a word names: its basename without a version selector, so that
// ./node_modules/.bin/vercel, 'vercel@2' and vercel@latest all name their tool.
function basename(word) {
  const name = word.slice(word.lastIndexOf('/') + 1);
  const at = name.indexOf('@', 1);
  return at === -1 ? name : name.slice(0, at);
}

// Skips options from index i; `values` lists the options whose value is the next word.
function skipOptions(words, i, values) {
  let j = i;
  const valueSet = new Set(values);
  while (j < words.length && words[j].startsWith('-') && words[j] !== '-') {
    if (words[j] === '--') return j + 1;
    j += valueSet.has(words[j]) ? 2 : 1;
  }
  return j;
}

// `env -S 'a b'` (also -Sa, --split-string=a) splits its string into words in place; the
// words after it stay arguments. env does not interpret shell operators in that string.
function envSplitString(words, i, out) {
  const values = new Set(WRAPPERS.get('env').values);
  for (let j = i + 1; j < words.length && words[j].startsWith('-'); j += values.has(words[j]) ? 2 : 1) {
    const word = words[j];
    const fused = /^(?:-S|--split-string=)(.+)$/su.exec(word);
    const separate = word === '-S' || word === '--split-string';
    if (fused || separate) {
      const split = splitCommands(fused ? fused[1] : (words[j + 1] ?? '')).flat();
      const rest = words.slice(j + (separate ? 2 : 1));
      analyzeWords([...words.slice(i, j), ...split, ...rest], out);
      return true;
    }
  }
  return false;
}

// `command -v NAME` / `command -V NAME` (also behind -p) only look a name up.
function isLookup(words, i) {
  if (basename(words[i]) !== 'command') return false;
  for (let j = i + 1; j < words.length && /^-[A-Za-z]+$/u.test(words[j]); j += 1) {
    if (/[vV]/u.test(words[j])) return true;
  }
  return false;
}

function skipWrapper(words, i, wrapper) {
  let j = skipOptions(words, i + 1, wrapper.values);
  while (j < words.length && ASSIGNMENT.test(words[j])) j += 1;
  return wrapper.positional ? j + 1 : j;
}

// sh/bash/zsh: with -c (alone or grouped) the command string is the first operand after the
// options; each o/O in a group takes the next word as its value (`-eo pipefail`).
function shellScript(words, i, out) {
  let j = i + 1;
  let sawC = false;
  while (j < words.length && /^[-+]./u.test(words[j])) {
    const word = words[j];
    if (word === '--' || word === '-') {
      j += 1;
      break;
    }
    if (word.startsWith('--')) {
      j += SHELL_VALUE_OPTIONS.has(word) ? 2 : 1;
    } else {
      if (word.includes('c')) sawC = true;
      j += 1 + (word.match(/[oO]/gu)?.length ?? 0);
    }
  }
  if (sawC && j < words.length) out.push(...analyzeCommand(words[j]));
}

const NPX_VALUE_OPTIONS = new Set(
  '-p --package --cache --prefix --registry --userconfig --loglevel -w --workspace --node-options --script-shell'.split(' '),
);

// npx / bunx: options come before the package; `-c 'cmd'` runs its string as a command line.
function npxOptions(words, i, out) {
  let j = i + 1;
  while (j < words.length && words[j].startsWith('-')) {
    const word = words[j];
    if (word === '--') return j + 1;
    if (word === '-c' || word === '--call') {
      out.push(...analyzeCommand(words[j + 1] ?? ''));
      return -1;
    }
    const fused = /^(?:-c|--call)=(.*)$/su.exec(word);
    if (fused) {
      out.push(...analyzeCommand(fused[1]));
      return -1;
    }
    j += NPX_VALUE_OPTIONS.has(word) ? 2 : 1;
  }
  return j;
}

function filterOf(words, j, base) {
  const fused = /^--filter=(.*)$/su.exec(words[j]);
  if (fused) return { filter: fused[1], width: 1 };
  if (words[j] === '--filter' || words[j] === '-F') return { filter: words[j + 1] ?? '', width: 2 };
  return { filter: null, width: pmValueOption(base, words[j]) ? 2 : 1 };
}

// pnpm / npm / yarn / bun: returns either a package script or the next program index.
function packageManager(words, i, base) {
  let j = i + 1;
  const filters = [];
  while (j < words.length && words[j].startsWith('-')) {
    const { filter, width } = filterOf(words, j, base);
    if (filter !== null) filters.push(filter);
    j += width;
  }
  const sub = words[j];
  if (sub === undefined) return { invocation: { program: base, args: [] } };
  if (PM_RUNNERS.has(sub)) return { nextIndex: skipOptions(words, j + 1, ['--package']) };
  let scriptIndex = j;
  if (sub === 'run' || sub === 'run-script') {
    scriptIndex = j + 1;
    while (scriptIndex < words.length && words[scriptIndex].startsWith('-')) {
      const { filter, width } = filterOf(words, scriptIndex, base);
      if (filter !== null) filters.push(filter);
      scriptIndex += width;
    }
  }
  return {
    invocation: {
      program: base,
      script: words[scriptIndex] ?? '',
      filters,
      args: words.slice(scriptIndex + 1),
    },
  };
}

// Reads the word at i: returns the index of the next word to read, or -1 when the
// invocation was recorded (or handed to a nested analysis).
function analyzeWord(words, i, out) {
  const word = words[i];
  const base = basename(word);
  if (ASSIGNMENT.test(word) || KEYWORDS.has(word)) return i + 1;
  if (isLookup(words, i)) return -1;
  if (base === 'env' && envSplitString(words, i, out)) return -1;
  if (WRAPPERS.has(base)) return skipWrapper(words, i, WRAPPERS.get(base));
  if (base === 'eval') {
    out.push(...analyzeCommand(words.slice(i + 1).join(' ')));
    return -1;
  }
  if (base === 'npx' || base === 'bunx') return npxOptions(words, i, out);
  if (PACKAGE_MANAGERS.has(base)) {
    const result = packageManager(words, i, base);
    if (!result.invocation) return result.nextIndex;
    out.push(result.invocation);
    return -1;
  }
  if (SHELLS.has(base)) shellScript(words, i, out);
  out.push({ program: base, args: words.slice(i + 1) });
  return -1;
}

function analyzeWords(words, out) {
  let i = 0;
  while (i !== -1 && i < words.length) i = analyzeWord(words, i, out);
}

/**
 * @param {string} src a shell command line
 * @returns {{program: string, args: string[], script?: string, filters?: string[]}[]}
 */
export function analyzeCommand(src) {
  const out = [];
  for (const words of splitCommands(src)) analyzeWords(words, out);
  return out;
}
