import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { MEMBERSHIP_YEAR_EXAMPLES } from '@interdomestik/domain-membership-billing/testing/calendar-examples';

import { formatLastCoveredDay, lastCoveredDayOf } from './last-covered-day';

/**
 * The host's zone belongs to the process: a test worker that is a thread cannot change it, and a
 * changed `TZ` there passes unnoticed. So the dates are read in a process started in that zone.
 */
function readDates() {
  return {
    /** Minutes behind UTC on 1 January 2027: proves which zone this process runs in. */
    offset: new Date('2027-01-01T00:00:00Z').getTimezoneOffset(),
    withoutOffset: formatLastCoveredDay('2027-08-31T22:00:00', 'mk', '—', null),
    examples: MEMBERSHIP_YEAR_EXAMPLES.map(({ name, end }) => ({
      name,
      day: lastCoveredDayOf(new Date(end), null),
      sq: formatLastCoveredDay(new Date(end), 'sq', '—', null),
      en: formatLastCoveredDay(end, 'en', '—', null),
    })),
  };
}

const self = fileURLToPath(import.meta.url);

export function readDatesOnHostIn(zone: string): ReturnType<typeof readDates> {
  const tsx = pathToFileURL(createRequire(self).resolve('tsx')).href;
  const output = execFileSync(process.execPath, ['--import', tsx, self], {
    encoding: 'utf8',
    env: { ...process.env, TZ: zone, NODE_OPTIONS: '' },
  });
  return JSON.parse(output);
}

// Started as a program by `readDatesOnHostIn`, never by an import.
if (process.argv[1] && resolve(process.argv[1]) === self) {
  process.stdout.write(JSON.stringify(readDates()));
}
