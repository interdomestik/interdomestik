import type { TenantTransaction } from '@interdomestik/database';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buyerCoverageFailure } from '../port/sale-buyers';
import { planCacheStatuses } from '../sponsors/cache-job';
import { getTenantMembershipLifecycleCounts } from '../subscription/lifecycle-reporting';
import { caseMembership, coverageCases } from './coverage-cases.test-support';

const h = vi.hoisted(() => ({ resolve: vi.fn(), members: vi.fn(), outlook: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(
      action({ select: () => ({ from: () => ({ where: () => Promise.resolve([]) }) }) })
    ),
}));
vi.mock('../sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
  effectiveCoverageMembers: h.members,
  readSponsorOutlook: h.outlook,
}));

beforeEach(() => {
  vi.clearAllMocks();
  h.outlook.mockResolvedValue(new Map());
});

describe('coverage case table: sales, counts and the sponsor cache', () => {
  it.each(coverageCases)('a new sale: $name', async testCase => {
    vi.useFakeTimers({ now: testCase.now });
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    const failure = await buyerCoverageFailure({} as TenantTransaction, 'tenant-1', 'member-1');
    vi.useRealTimers();
    expect(failure).toBe(testCase.access ? 'already_covered' : null);
  });

  it.each(coverageCases)('active member count: $name', async testCase => {
    const membership = caseMembership(testCase);
    h.members.mockResolvedValue(
      membership.source === 'none' ? [] : [{ userId: 'member-1', membership }]
    );
    const counts = await getTenantMembershipLifecycleCounts({
      authority: mintTestTenantAuthority('tenant-1'),
      now: testCase.now,
    });
    expect(counts.accessActive).toBe(testCase.access ? 1 : 0);
    expect(counts.sponsored).toBe(testCase.source === 'sponsor' ? 1 : 0);
  });

  it.each(coverageCases)('sponsor cache stays a roster fact: $name', testCase => {
    const row = {
      id: 'sub-1',
      userId: 'member-1',
      provider: 'group_sponsor',
      status: 'past_due',
    } as Parameters<typeof planCacheStatuses>[0][number];
    expect(
      planCacheStatuses([row], [{ userId: 'member-1', membership: caseMembership(testCase) }])
    ).toEqual([{ id: 'sub-1', status: testCase.source === 'sponsor' ? 'active' : 'canceled' }]);
  });
});
