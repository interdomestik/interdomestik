import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  caseMembership,
  coverageCases,
  caseSubscription,
} from '@interdomestik/domain-membership-billing/testing/coverage-cases';
import { describe, expect, it, vi } from 'vitest';

import type { UserSession } from '../types';
import { getAgentUsersCore } from './get-users';

const h = vi.hoisted(() => ({ resolve: vi.fn(), findMany: vi.fn() }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(action({ query: { user: { findMany: h.findMany } } })),
}));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage', () => ({
  resolveEffectiveMembership: h.resolve,
}));

const authority = mintTestTenantAuthority('tenant-1', { userId: 'admin-1', role: 'admin' });
const session = { user: { id: 'admin-1', role: 'admin', tenantId: 'tenant-1' } } as UserSession;

describe('coverage case table: agent member list', () => {
  it.each(coverageCases)('$name', async testCase => {
    h.findMany.mockResolvedValue([{ id: 'member-1', subscriptions: [caseSubscription] }]);
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    const [row] = await getAgentUsersCore({ authority, session });
    expect(row?.membershipSource).toBe(testCase.source);
    // The stored row never stands in for a period.
    if (testCase.source === 'period') expect(row?.subscription).toBeNull();
  });
});
