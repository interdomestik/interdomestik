import '@/test/tenant-transaction.test-support';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  caseMembership,
  coverageCases,
} from '../../../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveCardSubscription } from '../../../(app)/member/membership/card/membership-card-subscription';
import { getAdminUserProfileCore } from './_core';

const h = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(
      action({
        query: {
          user: {
            findFirst: () => Promise.resolve({ id: 'member-1', tenantId: 'tenant-1', agent: null }),
          },
          subscriptions: { findFirst: () => Promise.resolve(undefined) },
          userNotificationPreferences: { findFirst: () => Promise.resolve(undefined) },
        },
      })
    ),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
}));
vi.mock('./_claim-summary', () => ({
  summarizeAdminUserClaimsInTransaction: () => Promise.resolve({ counts: {}, recentClaims: [] }),
}));

afterEach(() => vi.useRealTimers());

describe('coverage case table: web readers', () => {
  it.each(coverageCases)('admin profile: $name', async testCase => {
    vi.useFakeTimers({ now: testCase.now });
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    const profile = await getAdminUserProfileCore({
      userId: 'member-1',
      authority: mintTestTenantAuthority('tenant-1', { userId: 'admin-1', role: 'tenant_admin' }),
      actor: { role: 'tenant_admin', branchId: null },
      recentClaimsLimit: 1,
    });
    expect(profile).toMatchObject({ kind: 'ok', membership: { source: testCase.source } });
    if (testCase.source === 'period') expect(profile).toMatchObject({ membershipStatus: 'active' });
  });

  // The card prints a plan. A period names none, so it has no card until one is decided for it.
  it.each(coverageCases)('member card: $name', testCase => {
    const card = resolveCardSubscription(caseMembership(testCase), testCase.now);
    expect(card !== null).toBe(testCase.access && testCase.source !== 'period');
  });
});
