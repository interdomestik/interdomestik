import { MEMBERSHIP_YEAR_EXAMPLES } from '@interdomestik/domain-membership-billing/testing/calendar-examples';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { formatLastCoveredDay, lastCoveredDayOf } from './last-covered-day';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('the last covered day on screens', () => {
  describe.each([
    ['UTC', 0],
    ['America/Los_Angeles', 480],
    ['Asia/Tokyo', -540],
  ])('with the host in %s', (zone, offset) => {
    it.each(MEMBERSHIP_YEAR_EXAMPLES)('$name', ({ end, lastDay }) => {
      vi.stubEnv('TZ', zone);
      expect(new Date('2027-01-01T00:00:00Z').getTimezoneOffset()).toBe(offset);
      const [year, month, day] = lastDay.split('-');
      expect(lastCoveredDayOf(new Date(end), null)).toBe(lastDay);
      expect(formatLastCoveredDay(new Date(end), 'sq', '—', null)).toBe(`${day}.${month}.${year}`);
      expect(formatLastCoveredDay(end, 'en', '—', null)).toBe(`${month}/${day}/${year}`);
    });
  });

  it('reads a timestamp without an offset as UTC, like the other date helpers', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(formatLastCoveredDay('2027-08-31T22:00:00', 'mk', '—', null)).toBe('31.08.2027');
  });

  it('names the only day of a cover without a whole day, never the day before its start', () => {
    const start = '2028-09-01T07:00:00Z';
    expect(formatLastCoveredDay('2028-09-01T15:00:00Z', 'sq', '—', start)).toBe('01.09.2028');
    expect(formatLastCoveredDay('2028-09-02T15:00:00Z', 'sq', '—', start)).toBe('01.09.2028');
    expect(formatLastCoveredDay('2028-09-03T15:00:00Z', 'sq', '—', start)).toBe('02.09.2028');
    expect(formatLastCoveredDay('2028-09-01T15:00:00Z', 'sq', '—', null)).toBe('31.08.2028');
  });

  it.each([null, undefined, '', 'invalid'])('returns the fallback for %s', value => {
    expect(lastCoveredDayOf(value, null)).toBeNull();
    expect(formatLastCoveredDay(value, 'sq', '—', null)).toBe('—');
  });
});
