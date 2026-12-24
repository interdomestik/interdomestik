import { describe, expect, it } from 'vitest';

import { addMembershipYear, lastCoveredDay, skopjeDate, skopjeDayStart } from './calendar';
import { MEMBERSHIP_YEAR_EXAMPLES } from '../testing/calendar-examples';

describe('Skopje civil dates', () => {
  it.each([
    ['2025-12-31T22:59:59.999Z', '2025-12-31'],
    ['2025-12-31T23:00:00.000Z', '2026-01-01'],
    ['2026-06-14T21:59:59.999Z', '2026-06-14'],
    ['2026-06-14T22:00:00.000Z', '2026-06-15'],
  ])('resolves %s to civil day %s', (instant, day) => {
    expect(skopjeDate(new Date(instant))).toBe(day);
  });
});

describe('inclusive membership year', () => {
  it.each([
    ['2024-02-29', '2025-02-27'],
    ['2023-03-01', '2024-02-29'],
    ['2025-12-31', '2026-12-30'],
    ['2026-01-01', '2026-12-31'],
  ])('covers %s through %s', (start, end) => {
    expect(addMembershipYear(start)).toBe(end);
  });

  it.each(['2025-02-29', '2026-04-31', '2026-1-01'])('refuses invalid date %s', day => {
    expect(() => addMembershipYear(day)).toThrow(RangeError);
  });
});

describe('worked examples of a membership year', () => {
  it.each(MEMBERSHIP_YEAR_EXAMPLES)('$name', ({ soldAt, firstDay, lastDay, end }) => {
    expect(skopjeDate(new Date(soldAt))).toBe(firstDay);
    expect(addMembershipYear(firstDay)).toBe(lastDay);
    expect(skopjeDayStart(lastDay, 1)).toEqual(new Date(end));
    expect(lastCoveredDay(new Date(end))).toBe(lastDay);
  });
});

describe('lastCoveredDay of an exclusive end', () => {
  it.each([
    ['midnight after the last day', '2027-08-31T22:00:00.000Z', '2027-08-31'],
    ['one millisecond before that midnight', '2027-08-31T21:59:59.999Z', '2027-08-30'],
    ['an older end at noon gives the last whole day', '2027-09-01T10:00:00.000Z', '2027-08-31'],
    ['the end of a leap February', '2028-02-29T23:00:00.000Z', '2028-02-29'],
    ['the turn of the year', '2030-12-31T23:00:00.000Z', '2030-12-31'],
    ['the day the clock goes forward', '2027-03-28T22:00:00.000Z', '2027-03-28'],
    ['the day the clock goes back', '2027-10-31T23:00:00.000Z', '2027-10-31'],
  ])('%s', (_name, end, day) => {
    expect(lastCoveredDay(new Date(end))).toBe(day);
  });

  it('refuses an invalid instant', () => {
    expect(() => lastCoveredDay(new Date(Number.NaN))).toThrow(RangeError);
  });

  it('gives back every day of ten years, over all clock changes', () => {
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2036, 0, 1); at += 86_400_000) {
      const day = new Date(at).toISOString().slice(0, 10);
      const start = skopjeDayStart(day);
      expect(skopjeDate(start)).toBe(day);
      expect(skopjeDate(new Date(start.getTime() - 1))).not.toBe(day);
      expect(lastCoveredDay(skopjeDayStart(day, 1))).toBe(day);
    }
  });
});
