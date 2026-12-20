#!/usr/bin/env node
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { runCli } from './playwright-lane-evidence-cli.mjs';

export { runCli } from './playwright-lane-evidence-cli.mjs';
export {
  playwrightReportArgs,
  setupReportEvidence,
  summarizePlaywrightReport,
} from './playwright-lane-evidence-policy.mjs';

const REPORT_FAILURES = new Map([
  ['REPORT_MISSING', 'report-missing'],
  ...[
    'REPORT_INVALID',
    'REPORT_PATH_OUTSIDE',
    'REPORT_JSON_INVALID',
    'REPORT_EMPTY',
    'SUITES_INVALID',
    'SPEC_INVALID',
    'SPEC_DUPLICATE',
    'SPEC_PATH_INVALID',
    'PROJECT_INVALID',
    'PROJECT_DUPLICATE',
    'OUTCOME_INVALID',
  ].map(code => [code, 'report-invalid']),
]);
const SCRIPT_PATH = fileURLToPath(import.meta.url);

if (process.argv[1] && path.resolve(process.argv[1]) === SCRIPT_PATH) {
  try {
    const { attemptGate } = runCli(process.argv.slice(2));
    // One grep-able line for the lead's merge tooling; the uploaded summary holds the details.
    if (!attemptGate.clean) console.log(`R04-FULL-M4-REQUIRED ${attemptGate.reasons.join(',')}`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const reason = REPORT_FAILURES.get(message);
    if (reason) console.log(`R04-FULL-M4-REQUIRED ${reason}`);
    console.error(message);
    process.exitCode = 1;
  }
}
