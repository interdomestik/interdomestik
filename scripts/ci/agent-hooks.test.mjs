// Contract tests for the Claude Code agent hooks (docs/engineering/CLAUDE-HOOKS-PROPOSAL.md).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { decide } from '../agent-hooks/refuse-command.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const COMMAND_LISTS = ['supabase', 'vercel', 'schema-push', 'force-push'];
const bash = command => JSON.stringify({ tool_name: 'Bash', tool_input: { command } });
const verdict = (lists, command) => decide(lists, bash(command));

function assertRefused(lists, command, pattern) {
  const result = verdict(lists, command);
  assert.equal(result.code, 2, `expected refusal: ${command}`);
  assert.match(result.message, pattern);
}

function assertAllowed(lists, command) {
  assert.deepEqual(verdict(lists, command), { code: 0 }, `expected pass: ${command}`);
}

test('negative input fails closed', () => {
  for (const raw of ['', '   \n', '{not json', 'null']) {
    const result = decide(COMMAND_LISTS, raw);
    if (raw === 'null') assert.equal(result.code, 0, 'non-Bash input passes');
    else assert.equal(result.code, 2, `refuses ${JSON.stringify(raw)}`);
  }
  assert.equal(decide(COMMAND_LISTS, JSON.stringify({ tool_name: 'Bash', tool_input: {} })).code, 2);
  assert.equal(decide([], bash('ls')).code, 2, 'no list is a misconfiguration');
  assert.equal(decide(['nope'], bash('ls')).code, 2, 'unknown list is a misconfiguration');
  assert.equal(verdict(COMMAND_LISTS, 'echo "unterminated').code, 2);
  assert.equal(verdict(COMMAND_LISTS, 'cat <<EOF\nnever closed').code, 2);
});

test('valid but empty input passes', () => {
  assertAllowed(COMMAND_LISTS, '');
  const edit = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'x' } });
  assert.deepEqual(decide(COMMAND_LISTS, edit), { code: 0 });
});

test('HOOK-01 refuses supabase in command position only', () => {
  for (const command of [
    'cd packages/database && supabase db push',
    'DATABASE_URL=x npx --yes supabase db push',
    'pnpm exec supabase status',
    'pnpm dlx supabase start',
    'pnpm supabase link',
    '/opt/homebrew/bin/supabase projects list',
    'env -u FOO sudo -u me supabase start',
    'echo ok; (supabase status)',
    'bash -lc "supabase db push"',
    'eval "supabase start"',
    'x=$(supabase status) && echo "$x"',
    'echo "$(supabase status)"',
    'echo `supabase status`',
    'timeout 10 supabase start',
  ]) {
    assertRefused(['supabase'], command, /R-24/u);
  }
  for (const command of [
    'rg -n "supabase" docs/',
    'cat supabase/config.toml',
    'ls packages/supabase-x',
    "git commit -m 'drop supabase usage'",
    'echo supabase',
    'pnpm --filter @supabase/supabase-js test',
  ]) {
    assertAllowed(['supabase'], command);
  }
});

test('HOOK-01 ignores here-document bodies and comments', () => {
  assertAllowed(['supabase'], "cat > notes.md <<'EOF'\nsupabase db push\nvercel deploy\nEOF\necho done");
  assertAllowed(['supabase'], 'git commit -F - <<-EOF\n\tsupabase start\n\tEOF');
  assertAllowed(['supabase'], 'echo hi # supabase start');
  assertRefused(['supabase'], "cat <<'EOF'\ntext\nEOF\nsupabase start", /R-24/u);
});

test('HOOK-02 refuses vercel', () => {
  assertRefused(['vercel'], 'vercel deploy --prod', /R-24/u);
  assertRefused(['vercel'], 'npx vercel env pull', /R-24/u);
  assertAllowed(['vercel'], 'cat apps/web/vercel.json');
  assertAllowed(['vercel'], 'rg vercel package.json 2>/dev/null');
});

test('HOOK-04 refuses schema pushes, allows the local push', () => {
  for (const command of [
    'pnpm db:push',
    'pnpm run db:push',
    'npm run db:push',
    'pnpm --filter @interdomestik/database push',
    'pnpm --filter @interdomestik/database exec drizzle-kit push',
    'npx drizzle-kit push --force',
  ]) {
    assertRefused(['schema-push'], command, /R-12/u);
  }
  for (const command of ['pnpm db:push:local', 'pnpm db:generate', 'npx drizzle-kit generate']) {
    assertAllowed(['schema-push'], command);
  }
});

test('force-push refusal finds the flag behind git options', () => {
  for (const command of [
    'git push --force origin main',
    'git push -f',
    'git push -uf origin x',
    'git -C /tmp/w push --force-with-lease',
    'git push origin +HEAD:main',
    'git push --force-if-includes origin x',
  ]) {
    assertRefused(['force-push'], command, /Force-pushing/u);
  }
  for (const command of [
    'git push -u origin claude/x',
    'git push origin HEAD',
    'git push --follow-tags',
    'git fetch --force',
    'echo git push --force',
  ]) {
    assertAllowed(['force-push'], command);
  }
});

test('HOOK-03 refuses rg -r and fused groups with r', () => {
  for (const command of [
    'rg -rn "withTenantAuthority" packages/',
    'rg -r x foo',
    'rg --replace=x foo',
    'rg -n --replace x foo',
    'cd a && rg -nr foo',
  ]) {
    assertRefused(['rg-replace'], command, /R-33/u);
  }
  for (const command of [
    'rg -n "withTenantAuthority" packages/',
    'rg -t rust foo',
    'rg -tr foo',
    'rg -e -r foo',
    'rg -g "*.rs" -n foo',
    'rg -n -- -r',
    'grep -rn foo .',
  ]) {
    assertAllowed(['rg-replace'], command);
  }
});

test('the hook entry points refuse through the process exit code', () => {
  const run = (script, args, input) =>
    spawnSync(process.execPath, [path.join(ROOT, 'scripts/agent-hooks', script), ...args], {
      input,
      encoding: 'utf8',
    });
  const refused = run('refuse-command.mjs', COMMAND_LISTS, bash('supabase start'));
  assert.equal(refused.status, 2);
  assert.match(refused.stderr, /^Refused by project hook: .*R-24/u);
  assert.equal(run('refuse-command.mjs', COMMAND_LISTS, bash('ls')).status, 0);
  assert.equal(run('refuse-command.mjs', COMMAND_LISTS, '').status, 2);
  assert.equal(run('refuse-rg-replace.mjs', [], bash('rg -rn x')).status, 2);
  assert.equal(run('refuse-rg-replace.mjs', [], bash('rg -n x')).status, 0);
});

test('.claude/settings.json wires every refusal list to the Bash matcher', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
  const bashHooks = settings.hooks.PreToolUse.filter(entry => entry.matcher === 'Bash');
  const commands = bashHooks.flatMap(entry => entry.hooks.map(hook => hook.command)).join('\n');
  for (const name of COMMAND_LISTS) assert.match(commands, new RegExp(`\\b${name}\\b`, 'u'));
  assert.match(commands, /refuse-rg-replace\.mjs/u);
  assert.ok(settings.permissions.deny.includes('Bash(supabase *)'));
});
