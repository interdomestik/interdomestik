#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { runCli } from './playwright-lane-evidence-cli.mjs';

export { runCli } from './playwright-lane-evidence-cli.mjs';
export {
  playwrightReportArgs,
  summarizePlaywrightReport,
} from './playwright-lane-evidence-policy.mjs';

const SCRIPT_PATH = fileURLToPath(import.meta.url);

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    const { attemptGate } = runCli(process.argv.slice(2));
    // One grep-able line for the lead's merge tooling; the uploaded summary holds the details.
    if (!attemptGate.clean) console.log(`R04-FULL-M4-REQUIRED ${attemptGate.reasons.join(',')}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
