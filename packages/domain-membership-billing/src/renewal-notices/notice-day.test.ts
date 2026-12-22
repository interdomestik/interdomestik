import { runInNewContext } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { isNoticeDue, noticeDay, noticeToday } from './notice-day';

describe('noticeDay: one calendar month before the last covered day', () => {
  it.each([
    ['the same day number of the month before', '2027-06-15', '2027-05-15'],
    ['across the turn of the year', '2027-01-20', '2026-12-20'],
    ['31 days to a month of 30', '2027-05-31', '2027-04-30'],
    ['31 days to a month of 31', '2027-08-31', '2027-07-31'],
    ['the last day of a month of 30 keeps its number', '2027-04-30', '2027-03-30'],
    ['31 March to a February of 28', '2027-03-31', '2027-02-28'],
    ['30 March to a February of 28', '2027-03-30', '2027-02-28'],
    ['29 March to a February of 28', '2027-03-29', '2027-02-28'],
    ['28 March to a February of 28', '2027-03-28', '2027-02-28'],
    ['31 March in a leap year', '2028-03-31', '2028-02-29'],
    ['29 March in a leap year', '2028-03-29', '2028-02-29'],
    ['28 March in a leap year', '2028-03-28', '2028-02-28'],
    ['29 February itself', '2028-02-29', '2028-01-29'],
    ['a century year that is no leap year', '2100-03-31', '2100-02-28'],
  ])('%s', (_name, lastCoveredDay, expected) => {
    expect(noticeDay(lastCoveredDay)).toBe(expected);
  });

  it.each(['2027-02-29', '2027-13-01', '2027-6-1', '', '2027-06-15T00:00:00Z', '0000-03-01'])(
    'refuses %j instead of guessing a date',
    value => {
      expect(() => noticeDay(value)).toThrow(RangeError);
    }
  );
});

describe('isNoticeDue', () => {
  const last = '2027-03-31';

  it.each([
    ['the day before the notice day', '2027-02-27', false],
    ['the notice day', '2027-02-28', true],
    ['a later day, when earlier runs were missed', '2027-03-15', true],
    ['the last covered day itself', '2027-03-31', true],
    ['the first day without cover', '2027-04-01', false],
    ['long past', '2028-03-15', false],
  ])('%s', (_name, today, due) => {
    expect(isNoticeDue(last, today)).toBe(due);
  });

  it('refuses a day that is not a civil date', () => {
    expect(() => isNoticeDue(last, '2027-02-30')).toThrow(RangeError);
  });
});

describe('noticeToday: the civil day in Skopje', () => {
  it.each([
    ['winter, one hour ahead of UTC', '2027-02-27T22:59:59.999Z', '2027-02-27'],
    ['winter midnight', '2027-02-27T23:00:00.000Z', '2027-02-28'],
    ['summer, two hours ahead of UTC', '2027-06-14T21:59:59.999Z', '2027-06-14'],
    ['summer midnight', '2027-06-14T22:00:00.000Z', '2027-06-15'],
  ])('%s', (_name, instant, day) => {
    expect(noticeToday(new Date(instant))).toBe(day);
  });

  it('accepts a valid Date of another JavaScript realm', () => {
    const foreign: Date = runInNewContext("new Date('2027-02-27T23:00:00.000Z')");
    expect(foreign instanceof Date).toBe(false);
    expect(noticeToday(foreign)).toBe('2027-02-28');
    expect(() => noticeToday(runInNewContext('new Date(NaN)'))).toThrow(RangeError);
  });

  it('refuses an object that only looks like a Date', () => {
    const getTime = () => Date.parse('2027-02-27T23:00:00.000Z');
    for (const fake of [
      { getTime },
      { getTime, valueOf: getTime },
      Object.create(Date.prototype),
    ]) {
      expect(() => noticeToday(fake)).toThrow(RangeError);
    }
  });

  it.each([undefined, null, false, 0, '1803772800000', '2027-02-28', new Date(Number.NaN)])(
    'refuses %s as an instant instead of reading the process clock or a wrong day',
    instant => {
      expect(() => noticeToday(instant as Date)).toThrow(RangeError);
    }
  );
});
