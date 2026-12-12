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
  const missing = [
    '',
    '   \n',
    '{not json',
    'null',
    '{}',
    '[]',
    JSON.stringify({ tool_name: 'Bash', tool_input: {} }),
    bash(''),
    bash('  '),
    JSON.stringify({ tool_name: '' }),
    JSON.stringify({ tool_name: ' ', tool_input: { command: 'ls' } }),
  ];
  for (const raw of missing) {
    assert.equal(decide(COMMAND_LISTS, raw).code, 2, `refuses ${JSON.stringify(raw)}`);
  }
  assert.equal(decide([], bash('ls')).code, 2, 'no list is a misconfiguration');
  assert.equal(decide(['nope'], bash('ls')).code, 2, 'unknown list is a misconfiguration');
  assert.equal(verdict(COMMAND_LISTS, 'echo "unterminated').code, 2);
  assert.equal(verdict(COMMAND_LISTS, 'cat <<EOF\nnever closed').code, 2);
  assert.equal(verdict(COMMAND_LISTS, "cat <<'EOF\nEOF").code, 2, 'unmatched delimiter quote');
  assert.equal(verdict(COMMAND_LISTS, '(echo hello').code, 2, 'unterminated subshell');
  assert.equal(verdict(COMMAND_LISTS, "cat <<'EOF'").code, 2, 'here-document without a body');
  assert.equal(verdict(COMMAND_LISTS, 'output=$(cat <<EOF)').code, 2, 'body missing in $(...)');
  assert.equal(verdict(COMMAND_LISTS, 'echo hello >').code, 2, 'redirection without a target');
  assert.equal(verdict(COMMAND_LISTS, 'echo hello > ; echo done').code, 2, 'target before ;');
  assert.equal(verdict(COMMAND_LISTS, 'printf ok)').code, 2, 'unmatched )');
  assertAllowed(COMMAND_LISTS, 'echo $((1 << 4)) $(( (2 + 3) * 4 )) "$((1 << 4))"');
  assert.equal(verdict(COMMAND_LISTS, 'printf ok > > out').code, 2, 'two redirections, one target');
  assert.equal(verdict(COMMAND_LISTS, 'case "$x" in a) printf ok ;;').code, 2, 'case without esac');
  assert.equal(verdict(COMMAND_LISTS, 'echo $((1) + 2))').code, 2, 'unmatched ) in arithmetic');
  assertAllowed(COMMAND_LISTS, 'echo hello > out.txt 2>&1');
});

test('valid input for another tool passes', () => {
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
    "env -S 'supabase status'",
    'env --split-string=supabase',
    'sudo --user root supabase start',
    "printf '%s\\n' foo | xargs -J % supabase %",
    "bash -o errexit -c 'supabase start'",
    'printf "%s" "$(case "$a" in status) supabase status ;; esac)"',
    'printf "%s" "$(if true; then case s in s) supabase status ;; esac; fi)"',
    "env -S 'CI=1' supabase status",
    "bash -eo pipefail -c 'supabase status'",
    "bash -c -e 'supabase status'",
    'cat <<"# END\\$"\ndata\n# END$\nsupabase status\n# END\\$',
    "pnpm dlx 'supabase@2' db push",
    "env -u NODE_OPTIONS -S 'pnpm exec supabase status'",
    './node_modules/.bin/supabase db push',
    'case "$p" in\nx) supabase start ;;\nesac',
    'case "$p" in (x) supabase start ;; esac',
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
    'command -v supabase',
    'command -V vercel',
    'command -p -v supabase',
    "env -S 'echo hello;supabase'",
    'printf "%s" "$(case s in other) : ;; supabase) : ;; esac)"',
    'npx prettier -c supabase',
    'case "$p" in\nsupabase|postgres) echo db ;;\nesac',
    'case "$p" in (supabase|postgres) echo db ;; esac',
  ]) {
    assertAllowed(['supabase'], command);
  }
});

test('HOOK-01 ignores here-document bodies and comments', () => {
  assertAllowed(['supabase'], "cat > notes.md <<'EOF'\nsupabase db push\nvercel deploy\nEOF\necho done");
  assertAllowed(['supabase'], 'git commit -F - <<-EOF\n\tsupabase start\n\tEOF');
  assertAllowed(['supabase'], 'echo hi # supabase start');
  assertRefused(['supabase'], "cat <<'EOF'\ntext\nEOF\nsupabase start", /R-24/u);
  assertAllowed(['supabase'], "cat <<'END OF INPUT'\nsupabase status\nEND OF INPUT");
  // An unquoted body expands substitutions; a quoted one is literal text.
  assertRefused(['supabase'], 'cat <<EOF\n$(supabase status)\nEOF', /R-24/u);
  assertRefused(['supabase'], 'cat <<EOF\nx `supabase status` y\nEOF', /R-24/u);
  assertAllowed(['supabase'], "cat <<'EOF'\n$(supabase status)\nEOF");
  assertAllowed(['supabase'], 'cat <<\\EOF\n$(supabase status)\nEOF');
  assertAllowed(['supabase'], 'cat <<EOF\nsupabase status \\$(supabase status)\nEOF');
  assertAllowed(['supabase'], 'cat <<EOF\n$((1 << 4))\nEOF');
  assertRefused(['supabase'], 'echo $((1 + $(supabase status)))', /R-24/u);
  assertRefused(['supabase'], 'echo "$((1 + $(supabase status)))"', /R-24/u);
});

test('HOOK-02 refuses vercel', () => {
  assertRefused(['vercel'], 'vercel deploy --prod', /R-24/u);
  assertRefused(['vercel'], 'npx vercel env pull', /R-24/u);
  assertRefused(['vercel'], 'sudo --user root vercel deploy', /R-24/u);
  assertRefused(['vercel'], 'npx vercel@latest --version', /R-24/u);
  assertRefused(['vercel'], 'pnpm -w vercel --version', /R-24/u);
  assertRefused(['vercel'], "npx --package=vercel --call='vercel --version'", /R-24/u);
  assertRefused(['vercel'], "npx --cache .npm-cache --call='vercel --version'", /R-24/u);
  assertRefused(
    ['vercel'],
    'status="$( (case "$b" in (main|release) echo protected ;; esac); vercel --version)"',
    /R-24/u,
  );
  assertAllowed(['vercel'], 'cat apps/web/vercel.json');
  assertAllowed(['vercel'], 'rg vercel package.json 2>/dev/null');
});

test('HOOK-04 refuses schema pushes, allows the local push', () => {
  for (const command of [
    'pnpm db:push',
    'pnpm run db:push',
    'npm run db:push',
    'pnpm --filter @interdomestik/database push',
    'pnpm --filter=@interdomestik/database push',
    'pnpm run --filter=@interdomestik/database push',
    'npx drizzle-kit@0.30.0 push',
    'npx drizzle-kit push:pg',
    'pnpm -C packages/database run push',
    'npm run push',
    'turbo run db:push',
    'turbo run @interdomestik/database#push',
    'pnpm turbo run db:push',
    'pnpm -w db:push',
    'turbo db:push',
    'turbo --ui stream run db:push',
    'drizzle-kit --config x push',
    'pnpm --filter @interdomestik/database exec drizzle-kit push',
    'npx drizzle-kit push --force',
  ]) {
    assertRefused(['schema-push'], command, /R-12/u);
  }
  for (const command of [
    'pnpm db:push:local',
    'pnpm db:generate',
    'npx drizzle-kit generate',
    'npx drizzle-kit@0.30.0 generate',
    'pnpm exec git push origin x',
    'pnpm -C packages/database exec drizzle-kit generate --name push',
    'pnpm exec turbo run test:unit --filter=@interdomestik/web -- -t push',
  ]) {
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
    'git -C . -c push.default=current push -- origin +HEAD:main',
    'git push -foreview=123 origin HEAD',
    'git push --repo=origin +main',
    'git push --mirror origin',
  ]) {
    assertRefused(['force-push'], command, /Force-pushing/u);
  }
  for (const command of [
    'git push -u origin claude/x',
    'git push origin HEAD',
    'git push --follow-tags',
    'git fetch --force',
    'echo git push --force',
    'git push -o ci.skip origin x',
    'git push -ofoo origin x',
    'git push -- +backup HEAD',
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
    "rg -g'*.png' -r x foo",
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

test('.claude/settings.json runs exactly the hook commands, with deny rules beside them', () => {
  const settings = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude/settings.json'), 'utf8'));
  const bashHooks = settings.hooks.PreToolUse.filter(entry => entry.matcher === 'Bash');
  const commands = bashHooks.flatMap(entry => entry.hooks.map(hook => [hook.type, hook.command]));
  const script = name => `node "$CLAUDE_PROJECT_DIR/scripts/agent-hooks/${name}"`;
  assert.deepEqual(commands, [
    ['command', `${script('refuse-command.mjs')} ${COMMAND_LISTS.join(' ')}`],
    ['command', script('refuse-rg-replace.mjs')],
  ]);
  for (const rule of ['Bash(supabase *)', 'Bash(npx supabase *)', 'Bash(vercel *)']) {
    assert.ok(settings.permissions.deny.includes(rule), rule);
  }
});
