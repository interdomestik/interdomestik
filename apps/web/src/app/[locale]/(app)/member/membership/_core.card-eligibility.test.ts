import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { getMembershipCoreMocks } from './membership-core-test-support';
import { getMemberMembershipOverviewCore } from './_core';

const h = getMembershipCoreMocks();
const args = { userId: 'member-1', tenantId: 'tenant-ks', now: new Date('2026-11-08') };
const windowEnd = new Date('2027-01-01');
const sponsorCoverage = {
  source: 'sponsor',
  entryId: 'entry-1',
  legalEntityId: 'legal-company',
  planId: 'family',
  planKey: 'family-year',
  windowStart: new Date('2026-01-01'),
  windowEnd,
  coverageEnd: windowEnd,
  lifecycle: { status: 'active', cancelAtPeriodEnd: false, gracePeriodEndsAt: null },
};

describe('membership overview card eligibility (same resolution as the card page)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.authorize.mockResolvedValue(mintTestTenantAuthority('tenant-ks'));
    h.findPlan.mockResolvedValue({ id: 'family-year', name: 'Family' });
  });

  it('offers the card to a sponsored member who has coverage but no subscriptions row', async () => {
    h.findSubscriptionMany.mockResolvedValue([]);
    h.resolve.mockResolvedValue(new Map([['member-1', sponsorCoverage]]));

    const overview = await getMemberMembershipOverviewCore(args);

    expect(overview.subscriptions).toEqual([]);
    expect(overview.cardSubscription).toEqual({
      kind: 'membership_proof',
      status: 'active',
      planId: 'family',
      currentPeriodStart: new Date('2026-01-01T00:00:00.000Z'),
      currentPeriodEnd: windowEnd,
      gracePeriodEndsAt: null,
    });
    // One resolution and one row read: card eligibility adds no database read.
    expect(h.resolve).toHaveBeenCalledOnce();
    expect(h.findSubscriptionMany).toHaveBeenCalledOnce();
  });

  it('offers the card to an active direct subscription alongside its record', async () => {
    const row = {
      id: 'sub-1',
      provider: 'paddle',
      status: 'active',
      planId: 'standard',
      plan: null,
    };
    const subscription = { ...row, currentPeriodEnd: windowEnd };
    h.findSubscriptionMany.mockResolvedValue([subscription]);
    h.resolve.mockResolvedValue(new Map([['member-1', { source: 'subscription', subscription }]]));

    const overview = await getMemberMembershipOverviewCore(args);

    expect(overview.subscriptions).toEqual([expect.objectContaining({ id: 'sub-1' })]);
    expect(overview.cardSubscription).toMatchObject({ status: 'active', planId: 'standard' });
  });

  it('offers no card without any membership', async () => {
    h.findSubscriptionMany.mockResolvedValue([]);
    h.resolve.mockResolvedValue(new Map());

    await expect(getMemberMembershipOverviewCore(args)).resolves.toEqual({
      subscriptions: [],
      cardSubscription: null,
    });
  });

  it('refuses another member before resolving anything', async () => {
    await expect(getMemberMembershipOverviewCore({ ...args, userId: 'member-2' })).resolves.toEqual(
      { subscriptions: [], cardSubscription: null }
    );
    expect(h.resolve).not.toHaveBeenCalled();
  });

  it('returns a fresh result per refusal, so mutating one never leaks into the next', async () => {
    const missingTenant = await getMemberMembershipOverviewCore({ ...args, tenantId: null });
    missingTenant.subscriptions.push({ id: 'leaked' } as never);

    const wrongMember = await getMemberMembershipOverviewCore({ ...args, userId: 'member-2' });

    expect(wrongMember).not.toBe(missingTenant);
    expect(wrongMember.subscriptions).toEqual([]);
    expect(await getMemberMembershipOverviewCore({ ...args, tenantId: null })).toEqual({
      subscriptions: [],
      cardSubscription: null,
    });
  });
});
