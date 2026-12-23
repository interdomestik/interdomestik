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
      expect(lastCoveredDayOf(new Date(end))).toBe(lastDay);
      expect(formatLastCoveredDay(new Date(end), 'sq', '—')).toBe(`${day}.${month}.${year}`);
      expect(formatLastCoveredDay(end, 'en', '—')).toBe(`${month}/${day}/${year}`);
    });
  });

  it('reads a timestamp without an offset as UTC, like the other date helpers', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    expect(formatLastCoveredDay('2027-08-31T22:00:00', 'mk', '—')).toBe('31.08.2027');
  });

  it.each([null, undefined, '', 'invalid'])('returns the fallback for %s', value => {
    expect(lastCoveredDayOf(value)).toBeNull();
    expect(formatLastCoveredDay(value, 'sq', '—')).toBe('—');
  });
});
