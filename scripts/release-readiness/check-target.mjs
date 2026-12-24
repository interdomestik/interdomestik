// Release readiness: reads the saved answers of one target and prints a finding per control.
// It opens no connection and needs no credential; a person collects the answers (docs/release/readiness-check.md).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  evaluateSettings,
  evaluateStartReport,
  evaluateTenantReads,
  verdictOf,
} from './evaluate-target.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const JOURNAL = 'packages/database/drizzle/meta/_journal.json';
const REPORT_PREFIX = '[startup-settings]';
const DOORS = { production: 'interdomestik.com', staging: 'staging.interdomestik.com' };
const USAGE = `Usage: node scripts/release-readiness/check-target.mjs --target production|staging --pilot-tenant <id> --project <ref>
  --settings <file>       answer of target-settings.sql
  --tenant-reads <file>   answer of tenant-reads.sql
  --start-report <file>   the [startup-settings] line of the application log
Add --opening for the last check before invitations: all three answers are then required.`;

export function expectedMigrations(root = ROOT) {
  const { entries } = JSON.parse(readFileSync(path.join(root, JOURNAL), 'utf8'));
  return {
    migrations: entries.length,
    newestMigration: Math.max(...entries.map(entry => entry.when)),
  };
}

/** Accepts the bare document, the report line of a log, and the one-cell list of an SQL editor. */
export function parseAnswer(text) {
  const marked = text.lastIndexOf(REPORT_PREFIX);
  const body = marked < 0 ? text : text.slice(marked + REPORT_PREFIX.length).split('\n')[0];
  let answer = JSON.parse(body.trim());
  if (Array.isArray(answer) && answer.length === 1) [answer] = answer;
  if (answer && !answer.kind) {
    const cell = answer.target_settings ?? answer.tenant_reads;
    answer = typeof cell === 'string' ? JSON.parse(cell) : cell;
  }
  return answer;
}

export function checkTarget(options, read = file => readFileSync(file, 'utf8')) {
  const door = DOORS[options.target];
  if (!door || !options['pilot-tenant'] || !options.project) throw new Error(USAGE);
  const expected = {
    ...expectedMigrations(),
    release: options.target,
    door,
    pilotTenant: options['pilot-tenant'],
    projectRef: options.project,
    opening: options.opening === true,
  };
  const checks = {
    settings: evaluateSettings,
    'tenant-reads': evaluateTenantReads,
    'start-report': evaluateStartReport,
  };
  const findings = [];
  for (const [name, evaluate] of Object.entries(checks)) {
    if (options[name]) findings.push(...evaluate(parseAnswer(read(options[name])), expected));
    else if (expected.opening) {
      findings.push({
        control: '-',
        title: `The answer ${name}`,
        status: 'fail',
        detail: 'not given',
      });
    }
  }
  if (findings.length === 0) throw new Error(USAGE);
  return { target: options.target, verdict: verdictOf(findings), findings };
}

function main() {
  const text = { type: 'string' };
  const { values } = parseArgs({
    options: {
      target: text,
      'pilot-tenant': text,
      project: text,
      settings: text,
      'tenant-reads': text,
      'start-report': text,
      opening: { type: 'boolean' },
    },
  });
  const result = checkTarget(values);
  for (const { control, title, status, detail } of result.findings) {
    console.log(`${status.toUpperCase().padEnd(6)} ${control.padEnd(15)} ${title}: ${detail}`);
  }
  console.log(`${result.verdict} ${result.target}`);
  process.exitCode = result.verdict === 'PASS' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'The check could not run.');
    process.exitCode = 2;
  }
}
