import type { TenantTransaction } from '@interdomestik/database';
import {
  getMembershipAccessBucket,
  membershipLifecycleGrantsAccess,
} from '@interdomestik/domain-membership-billing';
import {
  caseMembership,
  coverageCases,
} from '@interdomestik/domain-membership-billing/testing/coverage-cases';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { queueMembership } from '../support-handoffs/queue-membership';
import { getMatterAllowanceVisibilityForUser } from './matter-allowance';

const h = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
}));

beforeEach(() => vi.clearAllMocks());

describe('coverage case table: claims readers', () => {
  it.each(coverageCases)('matter allowance: $name', async testCase => {
    const limit = vi.fn().mockResolvedValue([{ id: 'sub-1', count: 0 }]);
    const query = { from: vi.fn().mockReturnThis(), where: vi.fn().mockReturnThis(), limit };
    const tx = { select: vi.fn(() => query) } as unknown as TenantTransaction;
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    const allowance = await getMatterAllowanceVisibilityForUser(
      { tx, tenantId: 'tenant-1', userId: 'member-1' },
      { now: testCase.now }
    );
    // Only a plan has an allowance: a period and no membership have none, and count nothing.
    if (testCase.source === 'period' || testCase.source === 'none') {
      expect(allowance).toBeNull();
      expect(limit).not.toHaveBeenCalled();
    } else {
      expect(allowance).not.toBeNull();
    }
  });

  it.each(coverageCases)('support queue: $name', testCase => {
    const row = queueMembership(caseMembership(testCase));
    expect(
      membershipLifecycleGrantsAccess(
        getMembershipAccessBucket({ subscription: row, now: testCase.now })
      )
    ).toBe(testCase.access);
    if (testCase.source === 'period') expect(row).toMatchObject({ planKey: null });
  });
});
