const skopjeCalendar = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Skopje',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function skopjeDate(instant: Date): string {
  const { day, month, year } = Object.fromEntries(
    skopjeCalendar.formatToParts(instant).map(part => [part.type, part.value])
  );
  return `${year.padStart(4, '0')}-${month}-${day}`;
}

/** The last covered civil day, one day before the clamped anniversary. */
export function addMembershipYear(startsOn: string): string {
  const date = new Date(`${startsOn}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(startsOn) ||
    Number.isNaN(date.getTime()) ||
    !date.toISOString().startsWith(`${startsOn}T`) ||
    date.getUTCFullYear() === 0
  ) {
    throw new RangeError('Expected a calendar date in YYYY-MM-DD');
  }
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const anniversaryDay = month === 1 && day === 29 ? 28 : day;
  date.setUTCFullYear(date.getUTCFullYear() + 1, month, anniversaryDay - 1);
  const [endsOn] = date.toISOString().split('T');
  if (endsOn.length !== 10) throw new RangeError('Membership end is outside YYYY-MM-DD');
  return endsOn;
}

const HOUR_MS = 3_600_000;

/** The instant a Skopje civil day begins, or the day `offsetDays` after it. */
export function skopjeDayStart(day: string, offsetDays = 0): Date {
  // Skopje is one or two hours ahead of UTC and never changes its clock at midnight.
  const midnight = new Date(`${day}T00:00:00Z`);
  midnight.setUTCDate(midnight.getUTCDate() + offsetDays);
  const summer = new Date(midnight.getTime() - 2 * HOUR_MS);
  const isMidnight = skopjeDate(summer) === midnight.toISOString().slice(0, 10);
  return isMidnight ? summer : new Date(midnight.getTime() - HOUR_MS);
}

/**
 * The last covered day of a membership whose cover stops at the exclusive instant `end`: the Skopje
 * day before the one `end` falls in. An end at midnight gives exactly the last day; an older end in
 * the middle of a day gives the last whole day, although access lasts until that instant.
 */
export function lastCoveredDay(end: Date): string {
  const day = new Date(`${skopjeDate(end)}T00:00:00.000Z`);
  day.setUTCDate(day.getUTCDate() - 1);
  return day.toISOString().slice(0, 10);
}

/** Calendar months in UTC, clamped to the target month's last day; never mutates its input. */
export function addMonths(date: Date, months: number): Date {
  if (!Number.isFinite(date.getTime()) || !Number.isInteger(months)) {
    throw new TypeError('Invalid date or month count');
  }
  const result = new Date(date);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(result);
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  result.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  if (!Number.isFinite(result.getTime())) throw new Error('Invalid date');
  return result;
}
