import '@/test/tenant-transaction.test-support';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  caseMembership,
  coverageCases,
} from '../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';

const h = vi.hoisted(() => ({ resolve: vi.fn(), findFirst: vi.fn(), admit: vi.fn() }));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({ requireAdmittedMember: h.admit }));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage/resolve', () => ({
  resolveEffectiveMembership: h.resolve,
}));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, callback: (tx: unknown) => unknown) =>
    callback({
      query: { subscriptions: { findFirst: h.findFirst } },
      select: () => ({
        from: () => ({ leftJoin: () => ({ where: () => Promise.resolve([{ count: 0 }]) }) }),
      }),
    }),
}));
vi.mock('next-intl/server', () => ({ getTranslations: vi.fn() }));
import { getDashboardSupplementalData } from './index';

afterEach(() => vi.useRealTimers());

describe('coverage case table: member dashboard', () => {
  it.each(coverageCases)('$name', async testCase => {
    vi.useFakeTimers({ now: testCase.now });
    const authority = mintTestTenantAuthority('tenant-1', { userId: 'member-1' });
    const stored = testCase.inputs.subscription;
    h.admit.mockResolvedValue({
      ok: true,
      authorized: { authority, session: { user: { id: 'member-1' } } },
    });
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    h.findFirst.mockResolvedValue(stored ?? undefined);

    const [subscription, , resolved] = await getDashboardSupplementalData();
    expect(resolved).toBe(true);
    // Condition of slice P6b: a period has no subscription record, so the dashboard shows no
    // membership for it. A company seat without a subscription row has the same gap today.
    const shown = testCase.access && testCase.source !== 'period' && stored !== null;
    expect(subscription?.status ?? null).toBe(shown ? 'active' : null);
  });
});
