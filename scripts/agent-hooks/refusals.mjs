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

function schemaPush(inv) {
  if (runs(inv, 'drizzle-kit') && inv.args.find(a => !a.startsWith('-')) === 'push') {
    return '`drizzle-kit push` is refused (AGENTS.md R-12); write a journaled SQL migration, or use `pnpm db:push:local` against a loopback database.';
  }
  const script = inv.script ?? '';
  if (script === 'db:push' || (script === 'push' && (inv.filters ?? []).length > 0)) {
    return `\`${inv.program} ${script}\` pushes a schema without a local-target guard (AGENTS.md R-12); use \`pnpm db:push:local\` or a journaled migration.`;
  }
  return null;
}

const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace']);

function isForceArg(arg) {
  if (arg === '--force' || arg.startsWith('--force-with-lease') || arg === '--force-if-includes') {
    return true;
  }
  if (/^-[A-Za-z]+$/u.test(arg)) return arg.includes('f');
  return arg.startsWith('+');
}

function forcePush(inv) {
  if (inv.program !== 'git') return null;
  let i = 0;
  while (i < inv.args.length && inv.args[i].startsWith('-')) {
    i += GIT_VALUE_OPTIONS.has(inv.args[i]) ? 2 : 1;
  }
  if (inv.args[i] !== 'push') return null;
  const rest = inv.args.slice(i + 1);
  const end = rest.indexOf('--');
  const options = end === -1 ? rest : rest.slice(0, end);
  if (options.some(isForceArg)) {
    return 'Force-pushing is refused for agent tools (AGENTS.md R-24); push a new commit instead, or ask the owner.';
  }
  return null;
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

function shortGroupHasReplace(arg) {
  for (const ch of arg.slice(1)) {
    if (ch === 'r') return { replace: true };
    if (RG_SHORT_VALUE.has(ch)) return { replace: false, takesNext: arg.endsWith(ch) };
  }
  return { replace: false, takesNext: false };
}

function rgReplace(inv) {
  if (inv.program !== 'rg') return null;
  for (let i = 0; i < inv.args.length; i += 1) {
    const arg = inv.args[i];
    if (arg === '--') return null;
    if (arg === '--replace' || arg.startsWith('--replace=')) return RG_REFUSAL;
    if (arg.startsWith('--')) {
      if (RG_LONG_VALUE.has(arg)) i += 1;
    } else if (arg.startsWith('-') && arg.length > 1) {
      const group = shortGroupHasReplace(arg);
      if (group.replace) return RG_REFUSAL;
      if (group.takesNext) i += 1;
    }
  }
  return null;
}

export const REFUSAL_LISTS = Object.freeze({
  supabase,
  vercel,
  'schema-push': schemaPush,
  'force-push': forcePush,
  'rg-replace': rgReplace,
});
