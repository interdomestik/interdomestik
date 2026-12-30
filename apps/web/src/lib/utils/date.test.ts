import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatPilotDate,
  formatPilotDateTime,
  formatPilotDateTimeWithUtc,
  formatPilotLongDate,
  formatPilotTime,
  pilotDateKey,
  resolveDateLocale,
  toPilotDateTimeAttribute,
} from './date';

const originalZone = process.env.TZ;
afterEach(() => {
  process.env.TZ = originalZone;
});

describe('shared presentation dates', () => {
  it('reuses the pilot date formatter when rendering many dates', async () => {
    vi.resetModules();
    const dateTimeFormat = Intl.DateTimeFormat;
    let constructions = 0;
    Intl.DateTimeFormat = new Proxy(dateTimeFormat, {
      construct(target, args, newTarget) {
        constructions += 1;
        return Reflect.construct(target, args, newTarget);
      },
    });
    try {
      const { formatPilotDate } = await import('./date');
      for (let day = 1; day <= 24; day += 1) {
        const padded = String(day).padStart(2, '0');
        expect(formatPilotDate(`2026-01-${padded}T08:04:00Z`, 'sq', '')).toBe(`${padded}.01.2026`);
      }
      expect(constructions).toBe(1);
    } finally {
      Intl.DateTimeFormat = dateTimeFormat;
    }
  });

  it.each(['sq', 'de', 'sr', 'mk'])('pads %s dates and uses a 24-hour clock', locale => {
    expect(formatPilotDate('2026-01-02T08:04:00Z', locale, '—')).toBe('02.01.2026');
    expect(formatPilotDateTime('2026-01-02T08:04:59Z', locale, '—')).toBe('02.01.2026 09:04');
  });
  it('preserves English date order with a 24-hour clock', () => {
    expect(formatPilotDateTime('2026-11-12T18:05:00Z', 'en', '—')).toBe('11/12/2026 19:05');
  });
  it.each([null, undefined, '', 'invalid'])('returns the supplied fallback for %s', value => {
    expect(formatPilotDate(value, 'sq', '—')).toBe('—');
    expect(formatPilotDateTime(value, 'sq', '—')).toBe('—');
  });
  it('handles the pilot daylight-saving boundary and midnight deterministically', () => {
    expect(formatPilotDateTime('2026-03-29T00:30:00Z', 'mk', '')).toBe('29.03.2026 01:30');
    expect(formatPilotDateTime('2026-03-29T01:30:00Z', 'mk', '')).toBe('29.03.2026 03:30');
    expect(formatPilotDateTime('2026-11-11T23:00:00Z', 'sq', '')).toBe('12.11.2026 00:00');
  });
  it('ignores host time zone, including for timestamps without offsets', () => {
    for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      expect(formatPilotDateTime('2026-11-11T23:30:00', 'sq', '')).toBe('12.11.2026 00:30');
    }
  });
});

describe('time element attribute', () => {
  it('reads an offsetless timestamp as UTC in any host zone, like the formatters', () => {
    for (const zone of ['UTC', 'America/Los_Angeles', 'Asia/Tokyo']) {
      process.env.TZ = zone;
      expect(toPilotDateTimeAttribute('2026-04-14T00:30:00')).toBe('2026-04-14T00:30:00.000Z');
      expect(formatPilotDate('2026-04-14T00:30:00', 'sq', '')).toBe('14.04.2026');
    }
  });

  it('keeps an explicit instant and refuses what cannot be read', () => {
    expect(toPilotDateTimeAttribute(new Date('2026-04-14T09:00:00Z'))).toBe(
      '2026-04-14T09:00:00.000Z'
    );
    expect(toPilotDateTimeAttribute('2026-04-14T09:00:00+02:00')).toBe('2026-04-14T07:00:00.000Z');
    expect(toPilotDateTimeAttribute('unknown')).toBeUndefined();
    expect(toPilotDateTimeAttribute(null)).toBeUndefined();
  });
});

describe('pilot time, day key and long date', () => {
  it('formats a 24-hour time and the pilot calendar day', () => {
    expect(formatPilotTime('2026-11-12T22:53:00Z', '')).toBe('23:53');
    expect(pilotDateKey('2026-11-12T23:30:00Z')).toBe('2026-11-13');
    expect(pilotDateKey('invalid')).toBe('');
    expect(formatPilotTime(null, '—')).toBe('—');
  });

  it('renders the Serbian long date in Latin script', () => {
    expect(resolveDateLocale('sr')).toBe('sr-Latn-RS');
    const text = formatPilotLongDate(new Date('2026-11-13T09:00:00Z'), 'sr');
    expect(text).toContain('novembar');
    expect(text).not.toMatch(/[\u0400-\u04FF]/);
    expect(formatPilotLongDate(new Date('2026-11-13T09:00:00Z'), 'sq')).toContain('nëntor');
  });
});

describe('pilot event time with UTC', () => {
  it.each([
    ['2026-12-29T13:35:00Z', 'sq', '29.12.2026 14:35 (13:35 UTC)'],
    ['2026-07-01T13:35:00Z', 'mk', '01.07.2026 15:35 (13:35 UTC)'],
    ['2026-12-28T23:35:00Z', 'sq', '29.12.2026 00:35 (28.12.2026 23:35 UTC)'],
    ['2026-07-01T22:35:00Z', 'en', '07/02/2026 00:35 (07/01/2026 22:35 UTC)'],
  ])('shows both time bases for %s', (value, locale, expected) => {
    expect(formatPilotDateTimeWithUtc(value, locale, '')).toBe(expected);
  });

  it('keeps the fallback for unreadable values', () => {
    expect(formatPilotDateTimeWithUtc('invalid', 'mk', '—')).toBe('—');
  });
});
