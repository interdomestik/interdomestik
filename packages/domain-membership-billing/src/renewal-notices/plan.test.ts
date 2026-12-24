import { describe, expect, it } from 'vitest';

import { skopjeDayStart } from '../port/calendar';
import { MEMBERSHIP_YEAR_EXAMPLES } from '../testing/calendar-examples';
import { noticeDay } from './notice-day';
import { planPeriodNotices } from './period-plan';
import {
  isRenewalNoticeDue,
  planMembershipRenewalNotices,
  RENEWAL_NOTICE_READ_DAYS,
  type RenewalSubscription,
} from './plan';

const now = new Date('2027-03-01T10:00:00.000Z');
const DAY = 86_400_000;
const endIn = (ms: number) => new Date(now.getTime() + ms);

function subscription(overrides: Partial<RenewalSubscription> = {}): RenewalSubscription {
  return {
    id: 'sub-1',
    tenantId: 'tenant-a',
    userId: 'member-1',
    status: 'active',
    provider: 'cash',
    currentPeriodEnd: endIn(10 * DAY),
    cancelAtPeriodEnd: false,
    canceledAt: null,
    ...overrides,
  };
}

describe('isRenewalNoticeDue', () => {
  const dueOn = (day: string, currentPeriodEnd: string) =>
    isRenewalNoticeDue(
      subscription({ currentPeriodEnd: new Date(currentPeriodEnd) }),
      new Date(skopjeDayStart(day).getTime() + 9 * 3_600_000)
    );

  it.each([
    ['31 August needs 31 July', '2027-08-31T22:00:00.000Z', '2027-07-31', '2027-08-31'],
    ['30 April needs 30 March', '2027-04-30T22:00:00.000Z', '2027-03-30', '2027-04-30'],
    ['31 March needs the last day of February', '2027-03-31T22:00Z', '2027-02-28', '2027-03-31'],
    ['28 February needs 28 January', '2027-02-28T23:00:00.000Z', '2027-01-28', '2027-02-28'],
    ['an older end at a clock time', '2027-09-01T10:00:00.000Z', '2027-07-31', '2027-08-31'],
  ])('is due from its calendar-month day through the last covered day: %s', (...example) => {
    const [, end, first, last] = example;
    const shift = (day: string, days: number) =>
      new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);
    expect(dueOn(shift(first, -1), end)).toBe(false);
    expect(dueOn(first, end)).toBe(true);
    expect(dueOn(last, end)).toBe(true);
    expect(dueOn(shift(last, 1), end)).toBe(false);
  });

  it('is not due at the end instant, after it, or without an end', () => {
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: endIn(0) }), now)).toBe(false);
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: endIn(-DAY) }), now)).toBe(false);
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: null }), now)).toBe(false);
  });

  it('gives no notice to a member who cancelled or whose membership ends by choice', () => {
    expect(isRenewalNoticeDue(subscription({ cancelAtPeriodEnd: true }), now)).toBe(false);
    expect(isRenewalNoticeDue(subscription({ canceledAt: endIn(-DAY) }), now)).toBe(false);
    expect(isRenewalNoticeDue(subscription({ status: 'canceled' }), now)).toBe(false);
  });

  it('gives no notice without current access or under sponsor coverage', () => {
    for (const status of ['past_due', 'paused', 'expired']) {
      expect(isRenewalNoticeDue(subscription({ status }), now)).toBe(false);
    }
    expect(isRenewalNoticeDue(subscription({ provider: 'group_sponsor' }), now)).toBe(false);
    expect(isRenewalNoticeDue(subscription({ status: 'trialing' }), now)).toBe(true);
  });
});

describe('planMembershipRenewalNotices', () => {
  it('plans one notice per due membership with the Skopje end date', () => {
    const plan = planMembershipRenewalNotices(
      'tenant-a',
      [subscription({ currentPeriodEnd: new Date('2027-03-10T23:30:00.000Z') })],
      now
    );
    // 23:30 UTC is already 11 March in Skopje, so 10 March is the last covered day.
    expect(plan).toEqual([
      {
        subscriptionId: 'sub-1',
        memberUserId: 'member-1',
        periodEnd: '2027-03-10',
      },
    ]);
  });

  it.each(MEMBERSHIP_YEAR_EXAMPLES)(
    'names the same last covered day as the period plan: $name',
    ({ firstDay, lastDay, noticeDay: first, end }) => {
      const at = new Date(skopjeDayStart(first).getTime() + 9 * 3_600_000);
      const row = subscription({ currentPeriodEnd: new Date(end) });
      expect(planMembershipRenewalNotices('tenant-a', [row], at)).toEqual([
        { subscriptionId: 'sub-1', memberUserId: 'member-1', periodEnd: lastDay },
      ]);
      const periods = planPeriodNotices({
        tenantId: 'tenant-a',
        today: first,
        existing: [],
        sources: [
          {
            kind: 'period',
            id: 'period-1',
            tenantId: 'tenant-a',
            memberUserId: 'member-1',
            firstCoveredDay: firstDay,
            lastCoveredDay: lastDay,
            ended: false,
            entityActive: true,
          },
        ],
      });
      expect(periods.planned.map(notice => notice.lastCoveredDay)).toEqual([lastDay]);
      expect(planMembershipRenewalNotices('tenant-a', [row], new Date(at.getTime() - DAY))).toEqual(
        []
      );
    }
  );

  it('never needs a row the queue does not read, over twenty years of last covered days', () => {
    const missed: string[] = [];
    for (let at = Date.UTC(2026, 0, 1); at < Date.UTC(2046, 0, 1); at += DAY) {
      const last = new Date(at).toISOString().slice(0, 10);
      const horizon = skopjeDayStart(noticeDay(last)).getTime() + RENEWAL_NOTICE_READ_DAYS * DAY;
      // The latest end with this last covered day: just before the second midnight after it.
      if (skopjeDayStart(last, 2).getTime() > horizon) missed.push(last);
    }
    expect(missed).toEqual([]);
  });

  it('never plans another tenant, even when the row is passed in', () => {
    const plan = planMembershipRenewalNotices(
      'tenant-a',
      [subscription({ tenantId: 'tenant-b', id: 'sub-b' }), subscription()],
      now
    );
    expect(plan.map(notice => notice.subscriptionId)).toEqual(['sub-1']);
  });

  it('repeats the same plan on a second run and starts a new notice for the next period', () => {
    const rows = [subscription()];
    const first = planMembershipRenewalNotices('tenant-a', rows, now);
    const second = planMembershipRenewalNotices('tenant-a', rows, new Date(now.getTime() + DAY));
    expect(second).toEqual(first);
    const renewed = planMembershipRenewalNotices(
      'tenant-a',
      [subscription({ currentPeriodEnd: endIn(375 * DAY) })],
      endIn(350 * DAY)
    );
    expect(renewed[0].periodEnd).not.toBe(first[0].periodEnd);
  });
});
