import { describe, expect, it } from 'vitest';

import { casePeriod, coverageCases } from './coverage-cases.test-support';
import { evaluateCoverage } from './evaluate';

describe('coverage case table: the evaluator', () => {
  it.each(coverageCases)('$name -> $source', ({ inputs, now, source }) => {
    expect(evaluateCoverage(inputs, now).source).toBe(source);
  });

  it('names the period, its entity and its Skopje window, and no plan', () => {
    const now = new Date('2027-06-01T10:00:00Z');
    expect(
      evaluateCoverage({ subscription: null, entries: [], periods: [casePeriod] }, now)
    ).toEqual({
      source: 'period',
      periodId: 'period-1',
      legalEntityId: 'entity-1',
      windowStart: new Date('2027-02-28T23:00:00Z'),
      windowEnd: new Date('2028-02-29T23:00:00Z'),
      lifecycle: { status: 'active', cancelAtPeriodEnd: false, gracePeriodEndsAt: null },
    });
  });

  it('uses the summer offset for a window that ends in summer', () => {
    const period = { ...casePeriod, lastDay: '2027-07-31' };
    expect(
      evaluateCoverage(
        { subscription: null, entries: [], periods: [period] },
        new Date('2027-07-31T21:59:59Z')
      )
    ).toMatchObject({ source: 'period', windowEnd: new Date('2027-07-31T22:00:00Z') });
  });

  it('takes the period in force when another one is ended', () => {
    const ended = { ...casePeriod, id: 'period-0', endedAt: new Date('2027-04-01T00:00:00Z') };
    expect(
      evaluateCoverage(
        { subscription: null, entries: [], periods: [ended, casePeriod] },
        new Date('2027-06-01T10:00:00Z')
      )
    ).toMatchObject({ periodId: 'period-1' });
  });
});
