import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getMembershipCoreMocks } from './membership-core-test-support';
import {
  getMemberLeavableSponsorEntryCore,
  getMemberMembershipOverviewCore,
  getMemberSubscriptionsCore,
} from './_core';

const h = getMembershipCoreMocks();
const row = { id: 'sub-1', provider: 'paddle', status: 'canceled', planId: 'old', plan: null };
const coverage = {
  source: 'sponsor',
  entryId: 'entry-1',
  legalEntityId: 'legal-company',
  planId: 'family',
  planKey: 'family-year',
  windowStart: new Date('2026-01-01'),
  windowEnd: new Date('2027-01-01'),
  coverageEnd: new Date('2028-01-01'),
  lifecycle: { status: 'active', cancelAtPeriodEnd: false, gracePeriodEndsAt: null },
};
const args = { userId: 'member-1', tenantId: 'tenant-ks', now: new Date('2026-11-08') };

describe('effective membership workspace', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.authorize.mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    h.findSubscriptionMany.mockResolvedValue([row]);
    h.findPlan.mockResolvedValue({ id: 'family-year', name: 'Family' });
  });
  it('source 1 overrides a canceled Paddle row with the sponsor plan, period and controller', async () => {
    h.resolve.mockResolvedValue(new Map([['member-1', coverage]]));
    const [result] = await getMemberSubscriptionsCore(args);
    expect(result).toMatchObject({
      status: 'active',
      planId: 'family',
      currentPeriodStart: coverage.windowStart,
      currentPeriodEnd: coverage.windowEnd,
      canceledAt: null,
      sponsorCoverage: coverage,
      grantsAccess: true,
      plan: { id: 'family-year', name: 'Family' },
    });
    expect(h.findPlan).toHaveBeenCalledWith({
      where: {
        op: 'and',
        args: [
          { op: 'eq', left: 'plans.tenant_id', right: 'tenant-ks' },
          { op: 'eq', left: 'plans.id', right: 'family-year' },
        ],
      },
    });
    expect(h.sponsorDisclosure).toHaveBeenCalledWith(
      expect.anything(),
      'tenant-ks',
      'legal-company'
    );
    // The disclosure is read in the page's own transaction: a pool of one connection has no second.
    expect(h.sponsorDisclosure.mock.calls[0][0]).toBe(h.resolve.mock.calls[0][0]);
    expect(h.getSubscriptionEntityDisclosureCore).not.toHaveBeenCalled();
    expect(h.resolve).toHaveBeenCalledWith(expect.anything(), 'tenant-ks', ['member-1'], args.now);
  });
  it('source 2 preserves the provider lifecycle', async () => {
    h.resolve.mockResolvedValue(
      new Map([['member-1', { source: 'subscription', subscription: row }]])
    );
    expect(await getMemberSubscriptionsCore(args)).toEqual([
      expect.objectContaining({ status: 'canceled', planId: 'old' }),
    ]);
    expect(h.sponsorDisclosure).not.toHaveBeenCalled();
  });
  it.each([
    ['EUR', '20.00', 'year', 'standard', 'standard'],
    ['EUR', '120.00', 'year', 'standard', undefined],
    ['MKD', '20.00', 'year', 'standard', undefined],
    ['EUR', '20.00', 'month', 'standard', undefined],
    ['EUR', '20.00', 'year', 'legacy-standard', undefined],
  ])(
    'requires a linked public offer for %s %s/%s on %s',
    async (currency, price, interval, planId, expected) => {
      const plan = {
        id: 'plan-linked',
        name: 'Recorded plan',
        tier: 'standard',
        tenantId: args.tenantId,
        isActive: true,
        currency,
        price,
        interval,
      };
      const direct = { ...row, tenantId: args.tenantId, planId, planKey: plan.id };
      h.findSubscriptionMany.mockResolvedValue([{ ...direct, plan }]);
      h.resolve.mockResolvedValue(
        new Map([['member-1', { source: 'subscription', subscription: direct }]])
      );
      const overview = await getMemberMembershipOverviewCore(args);
      expect(overview.publicOffer?.planId).toBe(expected);
      expect(overview.subscriptions[0]?.plan).toEqual({
        kind: 'membership_workspace_plan',
        id: plan.id,
        name: plan.name,
      });
    }
  );
  it('shows an ended direct membership as expired while keeping its historic subscription', async () => {
    const subscription = { ...row, status: 'active', currentPeriodEnd: args.now };
    h.findSubscriptionMany.mockResolvedValue([subscription]);
    h.resolve.mockResolvedValue(new Map([['member-1', { source: 'subscription', subscription }]]));
    expect(await getMemberSubscriptionsCore(args)).toEqual([
      expect.objectContaining({
        id: row.id,
        status: 'active',
        coverageStatus: 'expired',
        currentPeriodEnd: args.now,
      }),
    ]);
    expect(subscription.status).toBe('active');
  });
  const day = 24 * 60 * 60 * 1000;
  const at = (days: number) => new Date(args.now.getTime() + days * day);
  it.each([
    ['grace after the paid period', 'past_due', at(-1), at(7), true],
    ['grace that is over', 'past_due', at(-9), at(-1), false],
    ['past due without a stored grace period', 'past_due', at(9), null, false],
    ['a running period', 'active', at(9), null, true],
    ['an ended period', 'active', at(-1), null, false],
  ])('takes the answer of the access rule for %s', async (_name, status, end, grace, access) => {
    const subscription = {
      ...row,
      status,
      currentPeriodEnd: end,
      gracePeriodEndsAt: grace,
      cancelAtPeriodEnd: false,
    };
    h.findSubscriptionMany.mockResolvedValue([subscription]);
    h.resolve.mockResolvedValue(new Map([['member-1', { source: 'subscription', subscription }]]));
    expect(await getMemberSubscriptionsCore(args)).toMatchObject([{ grantsAccess: access }]);
  });
  it('refuses another member in the same tenant before reading their subscription', async () => {
    expect(await getMemberSubscriptionsCore({ ...args, userId: 'member-2' })).toEqual([]);
    expect(h.resolve).not.toHaveBeenCalled();
    expect(h.findSubscriptionMany).not.toHaveBeenCalled();
  });
  it('offers leave for a pending sponsored entry while the paid period runs', async () => {
    h.resolve.mockResolvedValue(
      new Map([['member-1', { source: 'subscription', subscription: row }]])
    );
    h.leavable.mockResolvedValue(['pending-entry']);
    expect(await getMemberSubscriptionsCore(args)).toEqual([
      expect.objectContaining({ sponsorLeaveEntryId: 'pending-entry' }),
    ]);
    expect(h.leavable).toHaveBeenCalledWith(
      expect.anything(),
      'tenant-ks',
      'member-1',
      expect.any(Date)
    );
  });
  it('source 3 makes a legacy active sponsor row inactive', async () => {
    h.findSubscriptionMany.mockResolvedValue([
      { ...row, status: 'active', provider: 'group_sponsor' },
    ]);
    h.resolve.mockResolvedValue(new Map([['member-1', { source: 'none' }]]));
    expect(await getMemberSubscriptionsCore(args)).toEqual([
      expect.objectContaining({ status: 'expired' }),
    ]);
  });
  it('source 3 with no row returns the empty workspace', async () => {
    h.findSubscriptionMany.mockResolvedValue([]);
    h.resolve.mockResolvedValue(new Map([['member-1', { source: 'none' }]]));
    expect(await getMemberSubscriptionsCore(args)).toEqual([]);
  });
  it('reads a leavable future sponsorship without any subscription row', async () => {
    h.leavable.mockResolvedValue(['future-entry']);
    expect(await getMemberLeavableSponsorEntryCore(args)).toBe('future-entry');
    h.leavable.mockResolvedValue([]);
    expect(await getMemberLeavableSponsorEntryCore(args)).toBeNull();
    h.authorize.mockResolvedValue(mintTestTenantAuthority('tenant-other'));
    h.leavable.mockClear();
    expect(await getMemberLeavableSponsorEntryCore(args)).toBeNull();
    expect(h.leavable).not.toHaveBeenCalled();
  });
  it.each([null, mintTestTenantAuthority('tenant-other')])(
    'refuses absent or mismatched session authority',
    async authority => {
      h.authorize.mockResolvedValue(authority);
      expect(await getMemberSubscriptionsCore(args)).toEqual([]);
      expect(h.resolve).not.toHaveBeenCalled();
      expect(h.findSubscriptionMany).not.toHaveBeenCalled();
    }
  );
});
