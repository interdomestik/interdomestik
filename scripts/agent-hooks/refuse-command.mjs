#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash (docs/engineering/CLAUDE-HOOKS-PROPOSAL.md, HOOK-01..04).
// Usage: node scripts/agent-hooks/refuse-command.mjs <list>... (lists in refusals.mjs).
// Reads the hook JSON on stdin. Exit 2 with one sentence on stderr refuses the call; a
// missing, empty or unparseable input, or an unknown list, also refuses (fail closed).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { REFUSAL_LISTS } from './refusals.mjs';
import { analyzeCommand } from './shell-invocations.mjs';

const REFUSED = 2;

/**
 * @param {string[]} lists refusal list names
 * @param {string} rawInput the hook's standard input
 * @returns {{ code: 0 | 2, message?: string }}
 */
export function decide(lists, rawInput) {
  const checks = lists.map(name => REFUSAL_LISTS.get(name));
  const unknown = lists.filter((_, k) => typeof checks[k] !== 'function');
  if (lists.length === 0 || unknown.length > 0) {
    return { code: REFUSED, message: `Hook misconfigured: unknown refusal list "${unknown}".` };
  }
  if (rawInput.trim() === '') {
    return { code: REFUSED, message: 'Hook input is missing, so the command was refused.' };
  }
  let input;
  try {
    input = JSON.parse(rawInput);
  } catch {
    return { code: REFUSED, message: 'Hook input is not JSON, so the command was refused.' };
  }
  if (typeof input?.tool_name !== 'string' || input.tool_name.trim() === '') {
    return { code: REFUSED, message: 'Hook input names no tool, so the call was refused.' };
  }
  if (input.tool_name !== 'Bash') return { code: 0 };
  const command = input.tool_input?.command;
  if (typeof command !== 'string' || command.trim() === '') {
    return { code: REFUSED, message: 'Hook input has no command, so it was refused.' };
  }
  let invocations;
  try {
    invocations = analyzeCommand(command);
  } catch (error) {
    return {
      code: REFUSED,
      message: `Refused: ${error.message}; split the command into simpler commands.`,
    };
  }
  for (const inv of invocations) {
    for (const check of checks) {
      const message = check(inv);
      if (message) return { code: REFUSED, message: `Refused by project hook: ${message}` };
    }
  }
  return { code: 0 };
}

export function main(lists) {
  let raw = '';
  try {
    raw = readFileSync(0, 'utf8');
  } catch {
    raw = '';
  }
  const result = decide(lists, raw);
  if (result.message) process.stderr.write(`${result.message}\n`);
  process.exitCode = result.code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
