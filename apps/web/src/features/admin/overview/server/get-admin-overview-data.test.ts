import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  withTenantAuthorityMock: vi.fn(),
  withTenantContextMock: vi.fn(),
  predicates: [] as SQL[],
}));

vi.mock('server-only', () => ({}));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: hoisted.withTenantContextMock,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: hoisted.withTenantAuthorityMock,
}));

import { getAdminOverviewData } from './get-admin-overview-data';

const RESULTS = [
  [{ value: 5 }],
  [{ value: 4 }],
  [{ value: 2 }],
  [{ value: 1 }],
  [{ stage: 'submitted', count: 2 }],
  [{ branchId: 'branch-a', branchName: 'Branch A', count: 2 }],
];

/** One drizzle-shaped read whose predicates are recorded and whose rows are fixed. */
function readOf(rows: unknown[]) {
  const ordered = { orderBy: () => rows };
  const builder = {
    from: () => builder,
    leftJoin: (_table: unknown, on: SQL) => {
      hoisted.predicates.push(on);
      return builder;
    },
    where: (predicate: SQL) => {
      hoisted.predicates.push(predicate);
      return Object.assign([...rows], { groupBy: () => ordered });
    },
  };
  return builder;
}

function authorityFor(tenantId: string, role: string | null, userId: string | null = 'user-1') {
  return mintTestTenantAuthority(tenantId, userId ? { userId, role } : {});
}

describe('getAdminOverviewData tenant authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.predicates = [];
    hoisted.withTenantAuthorityMock.mockImplementation(
      (_authority: unknown, run: (tx: unknown) => unknown) => {
        const results = [...RESULTS];
        return run({ select: () => readOf(results.shift() ?? []) });
      }
    );
  });

  it.each(['admin', 'tenant_admin', 'super_admin'])(
    'reads the %s overview under the given authority only',
    async role => {
      const authority = authorityFor('tenant-a', role);

      await expect(getAdminOverviewData(authority)).resolves.toEqual({
        kpis: { totalMembers: 5, totalAgents: 4, totalActiveClaims: 2, claimsUpdatedLast24h: 1 },
        claimsByStage: [{ stage: 'submitted', count: 2 }],
        claimsByBranch: [{ branchId: 'branch-a', branchName: 'Branch A', count: 2 }],
      });
      expect(hoisted.withTenantAuthorityMock).toHaveBeenCalledExactlyOnceWith(
        authority,
        expect.any(Function)
      );
      expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['tenant-a', 'tenant-b'],
    ['tenant-b', 'tenant-a'],
  ])('scopes every predicate to %s and never to %s', async (own, foreign) => {
    await getAdminOverviewData(authorityFor(own, 'admin'));

    // Six reads plus the tenant-bound branch join.
    expect(hoisted.predicates).toHaveLength(7);
    for (const predicate of hoisted.predicates) {
      const { params } = new PgDialect().sqlToQuery(predicate);
      expect(params).toContain(own);
      expect(params).not.toContain(foreign);
    }
  });

  it.each(['branch_manager', 'staff', 'agent', 'member', null])(
    'refuses a %s principal before opening a tenant transaction',
    async role => {
      await expect(getAdminOverviewData(authorityFor('tenant-a', role))).rejects.toThrow(
        'Forbidden: Tenant Overview'
      );
      expect(hoisted.withTenantAuthorityMock).not.toHaveBeenCalled();
    }
  );

  it('refuses an authority without a principal before opening a tenant transaction', async () => {
    await expect(getAdminOverviewData(authorityFor('tenant-a', null, null))).rejects.toThrow(
      'Forbidden: Tenant Overview'
    );
    expect(hoisted.withTenantAuthorityMock).not.toHaveBeenCalled();
  });
});
