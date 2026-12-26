// Refusal lists of the agent hooks (docs/engineering/CLAUDE-HOOKS-PROPOSAL.md).
// Each list maps an analysed invocation to a one-sentence refusal, or null.

// A package manager runs a binary by name too (`pnpm supabase …`).
const runs = (inv, name) => inv.program === name || inv.script === name;

const ASK_OWNER = 'ask the owner, who runs it outside the session';

function supabase(inv) {
  if (runs(inv, 'supabase')) {
    return `\`supabase\` commands do not run in a development session (AGENTS.md R-24); ${ASK_OWNER}.`;
  }
  return null;
}

function vercel(inv) {
  if (runs(inv, 'vercel')) {
    return `\`vercel\` and deploy commands do not run in a development session (AGENTS.md R-24); deploys run from the release workflow.`;
  }
  return null;
}

// The forms CHK-12 refuses in shell text (scripts/ci/schema-push-search.test.mjs): drizzle-kit
// push[:dialect], and a package script named push or db:push (also pkg#push) through a package
// manager or turbo; db:push:local is another name.
const PUSH_SCRIPT = /^(?:\S+#)?(?:db:)?push$/u;

// The first operand after the options (and their values) is the subcommand or the task list.
function operands(args, valueOptions) {
  const out = [];
  for (let i = 0; i < args.length; i += 1) {
    if (args[i] === '--') break;
    if (valueOptions.has(args[i])) i += 1;
    else if (!args[i].startsWith('-')) out.push(args[i]);
  }
  return out;
}

const DRIZZLE_KIT_VALUES = new Set(['--config']);
const TURBO_VALUES = new Set(['--filter', '-F', '--cwd', '--concurrency', '--output-logs']);

function schemaPush(inv) {
  const kitArgs = inv.program === 'drizzle-kit' ? inv.args : inv.script === 'drizzle-kit' && inv.args;
  if (kitArgs && /^push(?::|$)/u.test(operands(kitArgs, DRIZZLE_KIT_VALUES)[0] ?? '')) {
    return '`drizzle-kit push` is refused (AGENTS.md R-12); write a journaled SQL migration, or use `pnpm db:push:local` against a loopback database.';
  }
  const turboArgs = inv.program === 'turbo' ? inv.args : inv.script === 'turbo' && inv.args;
  const tasks = turboArgs ? operands(turboArgs, TURBO_VALUES) : [];
  // `turbo run db:push` or the shorthand `turbo db:push`.
  const turboTask = tasks.some(t => PUSH_SCRIPT.test(t));
  if (PUSH_SCRIPT.test(inv.script ?? '') || turboTask) {
    return `\`${inv.program} ${inv.script ?? 'run'}\` runs a schema push script (AGENTS.md R-12); use \`pnpm db:push:local\` or a journaled migration.`;
  }
  return null;
}

const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

// --mirror force-updates every remote ref (git-push(1)), so it counts as a force push.
const GIT_PUSH_LONG_FORCE = /^--(?:force(?:-with-lease(?:=.*)?|-if-includes)?|mirror)$/su;
const GIT_PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

// A fused short group forces when `f` comes before `o` (whose value is the rest of the group).
function shortGroupForces(arg) {
  for (const ch of arg.slice(1)) {
    if (ch === 'f') return true;
    if (ch === 'o') return false;
  }
  return false;
}

// Options come before `--`. The first operand names the remote; every later operand (also
// after `--`) is a refspec, and a leading `+` forces it.
function pushForces(args) {
  let optionsEnded = false;
  // With --repo the remote is given as an option, so every operand is a refspec.
  let operands = args.some(arg => arg === '--repo' || arg.startsWith('--repo=')) ? 1 : 0;
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!optionsEnded && arg === '--') optionsEnded = true;
    else if (optionsEnded || !arg.startsWith('-')) {
      operands += 1;
      if (operands > 1 && arg.startsWith('+')) return true;
    } else if (GIT_PUSH_LONG_FORCE.test(arg)) return true;
    else if (GIT_PUSH_VALUE_OPTIONS.has(arg)) i += 1;
    else if (!arg.startsWith('--') && shortGroupForces(arg)) return true;
  }
  return false;
}

function forcePush(inv) {
  if (inv.program !== 'git') return null;
  let i = 0;
  while (i < inv.args.length && inv.args[i].startsWith('-')) {
    i += GIT_VALUE_OPTIONS.has(inv.args[i]) ? 2 : 1;
  }
  if (inv.args[i] !== 'push' || !pushForces(inv.args.slice(i + 1))) return null;
  return 'Force-pushing is refused for agent tools (AGENTS.md R-24); push a new commit instead, or ask the owner.';
}

// ripgrep options whose value is the next word (so a fused group stops at them).
const RG_SHORT_VALUE = new Set('ABCEMTdefgjmt'.split(''));
const RG_LONG_VALUE = new Set(
  (
    '--regexp --file --glob --iglob --type --type-not --type-add --type-clear --max-count ' +
    '--max-depth --context --after-context --before-context --encoding --colors --sort --sortr ' +
    '--threads --max-filesize --path-separator --pre --pre-glob --engine --max-columns ' +
    '--context-separator --field-match-separator --field-context-separator --ignore-file ' +
    '--hyperlink-format --dfa-size-limit --regex-size-limit'
  ).split(' '),
);
const RG_REFUSAL =
  '`rg -r` rewrites every match in the output (AGENTS.md R-33); `rg` is recursive by default, so drop `-r` (or use `sed` for a replacement).';

// Each rg word maps to { refuse, end, skip }: refuse the command, stop option parsing, or skip
// that many following words (an option value). In a fused short group a value-taking flag
// ends the group, and when it is the last character its value is the next word.
const RG_PLAIN = Object.freeze({ refuse: false, end: false, skip: 0 });
const RG_VALUE = Object.freeze({ refuse: false, end: false, skip: 1 });
const RG_REFUSE = Object.freeze({ refuse: true, end: false, skip: 0 });
const RG_END = Object.freeze({ refuse: false, end: true, skip: 0 });

function shortGroup(arg) {
  for (let k = 1; k < arg.length; k += 1) {
    if (arg[k] === 'r') return RG_REFUSE;
    if (RG_SHORT_VALUE.has(arg[k])) return k === arg.length - 1 ? RG_VALUE : RG_PLAIN;
  }
  return RG_PLAIN;
}

function rgArg(arg) {
  if (arg === '--') return RG_END;
  if (arg === '--replace' || arg.startsWith('--replace=')) return RG_REFUSE;
  if (arg.startsWith('--')) return RG_LONG_VALUE.has(arg) ? RG_VALUE : RG_PLAIN;
  if (arg.startsWith('-') && arg.length > 1) return shortGroup(arg);
  return RG_PLAIN;
}

function rgReplace(inv) {
  if (inv.program !== 'rg') return null;
  for (let i = 0; i < inv.args.length; i += 1) {
    const kind = rgArg(inv.args[i]);
    if (kind.end) return null;
    if (kind.refuse) return RG_REFUSAL;
    i += kind.skip;
  }
  return null;
}

export const REFUSAL_LISTS = new Map([
  ['supabase', supabase],
  ['vercel', vercel],
  ['schema-push', schemaPush],
  ['force-push', forcePush],
  ['rg-replace', rgReplace],
]);
