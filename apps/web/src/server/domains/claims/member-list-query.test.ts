import { getTableColumns } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/pg-proxy';
import { claims } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import type { TenantTransaction } from '@interdomestik/database';
import { describe, expect, it, vi } from 'vitest';
import { getMemberCasesQuery } from './member-list-query';

const run = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/database/tenant-authority-context', () => ({ withTenantAuthority: run }));
vi.mock('@interdomestik/database/tenant-authority', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database/tenant-authority')>();
  return {
    ...actual,
    readTenantAuthority: (authority: Parameters<typeof actual.readTenantAuthority>[0]) => ({
      ...actual.readTenantAuthority(authority),
      purpose: 'session',
    }),
  };
});

const filters = { tenantId: 'tenant_ks', userId: 'member', branchId: null, role: 'member' };
const authority = mintTestTenantAuthority(filters.tenantId, {
  userId: filters.userId,
  role: 'member',
});

function setup() {
  const query = vi.fn(async (_sql: string, _params: unknown[]) => ({
    // An out-of-range page still has its aggregate row. Claim, claimant, and request are null.
    rows: [
      Array(Object.keys(getTableColumns(claims)).length + 3)
        .fill(null)
        .concat(23, 11, 11, 8, 3, 1),
    ],
  }));
  const db = drizzle(query);
  run.mockImplementation(async (_authority, read: (tx: TenantTransaction) => unknown) =>
    read(db as unknown as TenantTransaction)
  );
  return query;
}

describe('member case page and counts', () => {
  it.each(['your-turn', 'office', 'closed'] as const)(
    'applies %s to the page while counting the same searched own-case relation before pagination',
    async memberBucket => {
      const query = setup();
      const result = await getMemberCasesQuery(authority, {
        ...filters,
        search: 'windscreen',
        memberBucket,
        page: 3,
        perPage: 10,
      });
      expect(query).toHaveBeenCalledOnce();
      expect(run).toHaveBeenLastCalledWith(authority, expect.any(Function));
      const [call] = query.mock.calls;
      if (!call) throw new Error('Missing claims statement');
      const [statement, params] = call;
      expect(statement).toContain('"claim"."tenant_id" =');
      expect(statement).toContain('"claim"."userId" =');
      expect(statement).toContain('not exists');
      expect(statement).toMatch(/"member_case_counts" as \(select .* from "member_cases"\)/);
      expect(statement).toMatch(
        /"member_case_page" as \(select .*where "case_bucket" = \$\d+ .*limit \$\d+ offset \$\d+\)/
      );
      expect(params).toEqual(
        expect.arrayContaining(['tenant_ks', 'member', '%windscreen%', memberBucket, 10, 20])
      );
      expect(result).toEqual({
        rows: [],
        facets: { total: 23, matching: 11, active: 19, draft: 1, closed: 3 },
        memberCounts: { all: 23, 'your-turn': 11, office: 8, closed: 3 },
      });
    }
  );

  it('fails the read instead of returning fallback counts', async () => {
    const query = setup();
    const failure = new Error('database read failed');
    query.mockRejectedValueOnce(failure);
    await expect(getMemberCasesQuery(authority, filters)).rejects.toHaveProperty('cause', failure);
  });

  it('does not execute the member request projection for an ineligible principal', async () => {
    const query = setup();
    const staff = mintTestTenantAuthority(filters.tenantId, { userId: 'staff', role: 'staff' });
    await expect(
      getMemberCasesQuery(staff, { ...filters, userId: 'staff', role: 'staff' })
    ).rejects.toThrow();
    expect(query).not.toHaveBeenCalled();
  });
});
