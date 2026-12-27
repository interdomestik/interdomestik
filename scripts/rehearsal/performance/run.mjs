// Performance rehearsal (WP-17): many sessions at once replay a small fixed set of journeys on a mobile
// 4G profile and report the 75th percentile of each measure with its sample count.
//   REHEARSAL_PASSWORD=... node scripts/rehearsal/performance/run.mjs --roster <file> --waves 10 --output <file>
// Both files are names inside tmp/readiness of this checkout; another place is refused.
// Synthetic accounts only. On staging the owner starts it with --owner-run.
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

import { readRecord, recordPath, writeRecord } from '../../release-readiness/record-files.mjs';
import { expectedRows, JOURNEYS, takesPart } from './journeys.mjs';
import { commonInterval, judgeRun, LIMITS, summarise } from './measures.mjs';
import { applyProfile, observeTimings, PROFILE, watchRequests } from './page-measures.mjs';
import { readRoster } from './roster.mjs';

const HUNG_AFTER_MS = 10_000;
const fromWeb = createRequire(new URL('../../../apps/web/package.json', import.meta.url));
const { values: options } = parseArgs({
  options: {
    roster: { type: 'string' },
    waves: { type: 'string', default: '1' },
    output: { type: 'string' },
    without: { type: 'string', multiple: true, default: [] },
    'owner-run': { type: 'boolean', default: false },
  },
});
const waves = Number(options.waves);
const password = process.env.REHEARSAL_PASSWORD;
const unknown = options.without.filter(name => !JOURNEYS.some(journey => journey.name === name));
if (!options.roster || !password || !Number.isInteger(waves) || waves < 1 || unknown.length > 0) {
  throw new Error('Needs --roster <file>, --waves <n>, REHEARSAL_PASSWORD and known journey names');
}
// A wrong place for the result is refused before the first wave, not after the last one.
if (options.output) recordPath(options.output);
const { sessions, hosted } = readRoster(readRecord(options.roster), {
  ownerRun: options['owner-run'],
});
const journeys = JOURNEYS.filter(journey => !options.without.includes(journey.name));

async function runSession(browser, session, wave) {
  const context = await browser.newContext({
    viewport: PROFILE.viewport,
    isMobile: true,
    hasTouch: true,
    locale: session.locale,
  });
  const outcome = { session: session.id, samples: [], failures: [], hung: [], serverTimeouts: 0 };
  try {
    const page = await context.newPage();
    await page.addInitScript(observeTimings);
    await applyProfile(page);
    const requests = watchRequests(page, HUNG_AFTER_MS);
    const url = path => `${session.origin}/${session.locale}${path}`;
    outcome.startedAt = Date.now();
    for (const journey of journeys.filter(entry => takesPart(entry, session))) {
      const report = (measure, value) =>
        outcome.samples.push({
          wave,
          session: session.id,
          tenant: session.tenant,
          journey: journey.name,
          measure,
          value,
        });
      try {
        await journey.run({ page, session, password, url, report });
      } catch (error) {
        const reason = error instanceof Error ? error.message.split('\n')[0] : 'unknown';
        outcome.failures.push({ wave, session: session.id, journey: journey.name, reason });
        // Without a session nothing that follows can be measured.
        if (journey.name === 'sign-in') break;
      }
    }
    outcome.finishedAt = Date.now();
    Object.assign(outcome, requests.finish());
  } finally {
    await context.close();
  }
  return outcome;
}

const { chromium } = fromWeb('@playwright/test');
const browser = await chromium.launch();
const outcomes = [];
const waveSpans = [];
/** The sessions of one wave run together; the next wave starts only when all of them are done. */
async function runWaves(wave) {
  if (wave <= waves) {
    const finished = await Promise.all(sessions.map(session => runSession(browser, session, wave)));
    outcomes.push(...finished);
    waveSpans.push({ wave, commonMilliseconds: commonInterval(finished) });
    console.log(`[rehearsal] wave ${wave} of ${waves} finished`);
    await runWaves(wave + 1);
  }
}

try {
  await runWaves(1);
} finally {
  await browser.close();
}

const samples = outcomes.flatMap(outcome => outcome.samples);
const hungRequests = outcomes.flatMap(outcome => outcome.hung);
const run = {
  rows: summarise(samples, expectedRows(journeys, sessions, waves)),
  failures: outcomes.flatMap(outcome => outcome.failures),
  hung: hungRequests.length,
  serverTimeouts: outcomes.reduce((sum, outcome) => sum + outcome.serverTimeouts, 0),
  waves: waveSpans,
  sessions: sessions.length,
  hosted,
  notRun: options.without,
};
const verdict = judgeRun(run);
const record = {
  kind: 'performance-rehearsal',
  version: 1,
  measuredAt: new Date().toISOString(),
  profile: PROFILE,
  limits: LIMITS,
  ...verdict,
  ...run,
  hungRequests,
  samples,
};
if (options.output) writeRecord(options.output, `${JSON.stringify(record, null, 2)}\n`);
console.table(run.rows);
for (const failure of run.failures) console.log(JSON.stringify(failure));
for (const request of new Set(hungRequests)) console.log(`never ended: ${request}`);
console.log(`${verdict.class} ${verdict.passed ? 'WITHIN LIMITS' : 'NOT WITHIN LIMITS'}`);
for (const reason of [...verdict.trialBecause, ...verdict.reasons]) console.log(`- ${reason}`);
process.exitCode = verdict.passed ? 0 : 1;
