import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  caseMembership,
  coverageCases,
} from '@interdomestik/domain-membership-billing/testing/coverage-cases';
import { describe, expect, it, vi } from 'vitest';

import { getMemberPortalMembership } from './get-member-portal-membership';

const h = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(action({})),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
}));

describe('coverage case table: member portal', () => {
  it.each(coverageCases)('$name', async testCase => {
    const membership = caseMembership(testCase);
    h.resolve.mockResolvedValue(new Map([['member-1', membership]]));
    const portal = await getMemberPortalMembership({
      authority: mintTestTenantAuthority('tenant-1'),
      memberId: 'member-1',
      now: testCase.now,
    });
    expect(portal.grantsNewCaseAccess).toBe(testCase.access);
    if (membership.source === 'period') {
      expect(portal).toEqual({
        bucket: 'active',
        currentPeriodStart: membership.windowStart,
        currentPeriodEnd: membership.windowEnd,
        grantsNewCaseAccess: true,
      });
    }
  });
});
