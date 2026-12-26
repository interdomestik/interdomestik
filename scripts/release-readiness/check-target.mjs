// Release readiness: reads the saved answers of one target and prints a finding per control.
// It opens no connection and needs no credential; a person collects the answers (docs/release/readiness-check.md).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { hostedAuthHosts } from '../../apps/web/src/lib/auth/deployment-hosts.ts';
import {
  evaluateSettings,
  evaluateStartReport,
  evaluateTenantReads,
  verdictOf,
} from './evaluate-target.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const JOURNAL = 'packages/database/drizzle/meta/_journal.json';
const REPORT_PREFIX = '[startup-settings]';
const RELEASES = new Set(['production', 'staging']);
const USAGE = `Usage: node scripts/release-readiness/check-target.mjs --target production|staging --pilot-tenant <id> --project <ref>
  --settings <file>       answer of target-settings.sql
  --tenant-reads <file>   answer of tenant-reads.sql
  --start-report <file>   the [startup-settings] line of the application log
Only all three answers together can end in PASS; an answer that is not given asks for a review.
Add --opening for the last check before invitations: an answer that is not given then fails.`;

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
  if (
    !RELEASES.has(options.target) ||
    !options['pilot-tenant'] ||
    !/^[a-z]{20}$/u.test(options.project ?? '')
  ) {
    throw new Error(USAGE);
  }
  const expected = {
    ...expectedMigrations(),
    release: options.target,
    // The application's own list, read from this checkout: its first host is the door.
    signInHosts: hostedAuthHosts(options.target),
    pilotTenant: options['pilot-tenant'],
    projectRef: options.project,
    opening: options.opening === true,
  };
  const checks = {
    settings: evaluateSettings,
    'tenant-reads': evaluateTenantReads,
    'start-report': evaluateStartReport,
  };
  if (!expected.opening && !Object.keys(checks).some(name => options[name])) throw new Error(USAGE);
  const findings = [];
  for (const [name, evaluate] of Object.entries(checks)) {
    if (options[name]) findings.push(...evaluate(parseAnswer(read(options[name])), expected));
    else {
      findings.push({
        control: '-',
        title: `The answer ${name}`,
        status: expected.opening ? 'fail' : 'review',
        detail: 'not given',
      });
    }
  }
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
