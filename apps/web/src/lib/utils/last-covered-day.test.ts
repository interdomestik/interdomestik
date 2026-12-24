import { MEMBERSHIP_YEAR_EXAMPLES } from '@interdomestik/domain-membership-billing/testing/calendar-examples';
import { beforeAll, describe, expect, it } from 'vitest';

import { formatLastCoveredDay, lastCoveredDayOf } from './last-covered-day';
import { readDatesOnHostIn } from './last-covered-day.host-zone.test-support';

describe('the last covered day on screens', () => {
  describe.each([
    ['UTC', 0],
    ['America/Los_Angeles', 480],
    ['Asia/Tokyo', -540],
  ])('with the host in %s', (zone, offset) => {
    let host: ReturnType<typeof readDatesOnHostIn>;
    beforeAll(() => {
      host = readDatesOnHostIn(zone);
    }, 30_000);

    it.each(MEMBERSHIP_YEAR_EXAMPLES)('$name', ({ name, lastDay }) => {
      expect(host.offset).toBe(offset);
      const [year, month, day] = lastDay.split('-');
      expect(host.examples.find(example => example.name === name)).toEqual({
        name,
        day: lastDay,
        sq: `${day}.${month}.${year}`,
        en: `${month}/${day}/${year}`,
      });
    });

    it('reads a timestamp without an offset as UTC, like the other date helpers', () => {
      expect(host.offset).toBe(offset);
      expect(host.withoutOffset).toBe('31.08.2027');
    });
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
