import { beforeEach, describe, expect, it } from 'vitest';

import {
  caseMembership,
  coverageCases,
} from '../../../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';
import { getMembershipCoreMocks } from './membership-core-test-support';
import { getMemberMembershipOverviewCore } from './_core';

const h = getMembershipCoreMocks();

beforeEach(() => {
  h.findPlan.mockResolvedValue(null);
  h.leavable.mockResolvedValue([]);
});

describe('coverage case table: membership overview', () => {
  it.each(coverageCases)('$name', async testCase => {
    const effective = caseMembership(testCase);
    const stored = testCase.inputs.subscription;
    h.resolve.mockResolvedValue(new Map([['member-1', effective]]));
    h.findSubscriptionMany.mockResolvedValue(stored ? [{ ...stored, plan: null }] : []);
    const overview = await getMemberMembershipOverviewCore({
      userId: 'member-1',
      tenantId: 'tenant-ks',
      now: testCase.now,
    });

    expect(overview.cardSubscription !== null).toBe(
      testCase.access && testCase.source !== 'period'
    );
    const [record] = overview.subscriptions;
    expect(overview.subscriptions).toHaveLength(stored ? 1 : 0);
    if (!record) return;
    if (effective.source === 'subscription') {
      expect(record.status).toBe('active');
      expect(record.coverageStatus).toBe(testCase.access ? undefined : 'expired');
    } else if (effective.source === 'sponsor') {
      expect(record).toMatchObject({ status: 'active', planId: 'family' });
    } else {
      // Condition of slice P6b: this page has no view of a period yet. A member with a period
      // sees no membership, or here an old subscription as expired. No reader supplies periods.
      expect(testCase.source).toBe('period');
      expect(record.status).toBe('expired');
    }
  });
});
