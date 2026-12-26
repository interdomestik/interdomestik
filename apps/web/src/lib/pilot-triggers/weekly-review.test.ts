import { expect, it } from 'vitest';

import { lastFullWeek } from './weekly-review';

it.each([
  // Monday just after midnight in Skopje is still Sunday in UTC.
  ['2026-12-20T23:30:00Z', '2026-12-14', '2026-12-13T23:00:00.000Z', '2026-12-20T23:00:00.000Z'],
  ['2026-12-20T22:30:00Z', '2026-12-07', '2026-12-06T23:00:00.000Z', '2026-12-13T23:00:00.000Z'],
  // The week of the clock change has 169 hours.
  ['2026-10-28T09:00:00Z', '2026-10-19', '2026-10-18T22:00:00.000Z', '2026-10-25T23:00:00.000Z'],
])('the last full week in Skopje at %s starts on %s', (now, monday, from, to) => {
  const week = lastFullWeek(new Date(now));
  expect([week.monday, week.from.toISOString(), week.to.toISOString()]).toEqual([monday, from, to]);
});
