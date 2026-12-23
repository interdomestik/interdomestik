import type { IngressCapability } from '@interdomestik/database/ingress';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';

import {
  caseMembership,
  coverageCases,
} from '../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';

const h = vi.hoisted(() => ({ coverage: vi.fn(), scheduled: vi.fn(), rows: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  listScheduledTenantWork: h.scheduled,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: unknown) => unknown) => {
    const query = {
      from: () => query,
      innerJoin: () => query,
      where: () => query,
      limit: h.rows,
    };
    return Promise.resolve(action({ select: () => query }));
  },
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  effectiveCoverageMembers: h.coverage,
}));
import { selectActiveSubscriptionMembers } from './_scheduled-members';

const ingress = Object.freeze({}) as IngressCapability<'cron'>;

describe('coverage case table: scheduled member selection', () => {
  it.each(coverageCases)('$name', async testCase => {
    const membership = caseMembership(testCase);
    const stored = testCase.inputs.subscription;
    vi.clearAllMocks();
    h.scheduled.mockResolvedValue([
      { tenantId: 'tenant-1', authority: mintTestTenantAuthority('tenant-1') },
    ]);
    h.coverage.mockResolvedValue(
      membership.source === 'none' ? [] : [{ userId: 'member-1', membership }]
    );
    // The final query starts from the subscriptions table: no stored row, no result.
    h.rows.mockResolvedValue(stored ? [{ userId: 'member-1', subId: stored.id }] : []);

    const selected = await selectActiveSubscriptionMembers({
      ingress,
      limit: 10,
      now: testCase.now,
    });
    // Coverage alone decides whether the member is looked up.
    expect(h.rows).toHaveBeenCalledTimes(testCase.access ? 1 : 0);
    // Condition of slice P6b: a member with a period but no subscription row is dropped here, as
    // a company seat without a row is today. The mails are keyed by the subscription id.
    expect(selected).toEqual(
      testCase.access && stored ? [{ userId: 'member-1', subId: 'sub-1' }] : []
    );
  });
});
