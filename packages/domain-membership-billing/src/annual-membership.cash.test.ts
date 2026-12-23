import { afterEach, describe, expect, it, vi } from 'vitest';

import { createCashAnnualMembershipFulfillment } from './annual-membership';
import { addMembershipYear, lastCoveredDay, skopjeDate } from './port/calendar';
import { MEMBERSHIP_YEAR_EXAMPLES } from './testing/calendar-examples';

describe('createCashAnnualMembershipFulfillment', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  describe.each([
    ['UTC', 0],
    ['America/Los_Angeles', 480],
    ['Asia/Tokyo', -540],
  ])('on a server in %s', (zone, offset) => {
    it.each(MEMBERSHIP_YEAR_EXAMPLES)('$name', ({ soldAt, end, lastDay }) => {
      vi.stubEnv('TZ', zone);
      expect(new Date('2027-01-01T00:00:00Z').getTimezoneOffset()).toBe(offset);
      const now = new Date(soldAt);
      const state = createCashAnnualMembershipFulfillment('standard', now, 'plan-key');
      expect(state).toEqual({
        status: 'active',
        planId: 'standard',
        planKey: 'plan-key',
        currentPeriodStart: now,
        currentPeriodEnd: new Date(end),
      });
      expect(lastCoveredDay(state.currentPeriodEnd)).toBe(lastDay);
    });
  });

  it('covers whole Skopje days for a sale in any half hour of ten years', () => {
    const wrong: string[] = [];
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2036, 0, 1); at += 1_800_000) {
      const now = new Date(at);
      const { currentPeriodEnd } = createCashAnnualMembershipFulfillment('standard', now);
      if (lastCoveredDay(currentPeriodEnd) !== addMembershipYear(skopjeDate(now))) {
        wrong.push(now.toISOString());
      }
    }
    expect(wrong).toEqual([]);
  });
});
