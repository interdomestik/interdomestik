import '@/test/tenant-transaction.test-support';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  caseMembership,
  coverageCases,
} from '../../../../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';
import { getAgentClientProfileCore } from './_core';

const h = vi.hoisted(() => ({ resolve: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(
      action({
        query: {
          user: { findFirst: () => Promise.resolve({ id: 'member-1' }) },
          userNotificationPreferences: { findFirst: () => Promise.resolve(undefined) },
          memberActivities: { findMany: () => Promise.resolve([]) },
        },
        select: () => ({
          from: () => ({ where: () => ({ limit: () => Promise.resolve([{ id: 'link' }]) }) }),
        }),
      })
    ),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
}));
vi.mock('@interdomestik/domain-agent', () => ({ getAgentMemberDetail: vi.fn() }));

afterEach(() => vi.useRealTimers());

describe('coverage case table: agent member detail', () => {
  it.each(coverageCases)('$name', async testCase => {
    vi.useFakeTimers({ now: testCase.now });
    const effective = caseMembership(testCase);
    h.resolve.mockResolvedValue(new Map([['member-1', effective]]));
    const profile = await getAgentClientProfileCore({
      memberId: 'member-1',
      viewer: { id: 'agent-1', role: 'agent' },
      authority: mintTestTenantAuthority('tenant-1', { userId: 'agent-1', role: 'agent' }),
    });
    // This view shows the stored status of an ended subscription beside its end date.
    expect(profile).toMatchObject({
      kind: 'ok',
      membership: {
        source: testCase.source,
        status: testCase.source === 'none' ? 'none' : 'active',
        subscription: effective.source === 'subscription' ? effective.subscription : null,
      },
    });
    if (effective.source === 'period') {
      expect(profile).toMatchObject({
        membership: {
          planId: null,
          currentPeriodStart: effective.windowStart,
          currentPeriodEnd: effective.windowEnd,
        },
      });
    }
  });
});
