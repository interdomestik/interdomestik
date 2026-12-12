import { describe, expect, it } from 'vitest';

import { isRenewalNoticeDue, planMembershipRenewalNotices, type RenewalSubscription } from './plan';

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
  it('is due when the period ends within thirty days, including exactly thirty days', () => {
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: endIn(30 * DAY) }), now)).toBe(true);
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: endIn(1) }), now)).toBe(true);
  });

  it('is not due one millisecond past thirty days, at the end instant, or after it', () => {
    expect(isRenewalNoticeDue(subscription({ currentPeriodEnd: endIn(30 * DAY + 1) }), now)).toBe(
      false
    );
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
    // 23:30 UTC is already the next civil day in Europe/Skopje.
    expect(plan).toEqual([
      {
        subscriptionId: 'sub-1',
        memberUserId: 'member-1',
        periodEnd: '2027-03-11',
      },
    ]);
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
