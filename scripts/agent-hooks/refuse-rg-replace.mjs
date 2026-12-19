#!/usr/bin/env node
// Claude Code PreToolUse hook for Bash: HOOK-03, refuse `rg -r` / `rg --replace` (AGENTS.md R-33).
import { main } from './refuse-command.mjs';

main(['rg-replace']);
