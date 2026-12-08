import type { TenantTransaction } from '@interdomestik/database';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { canStaffChangeCase } from './case-change-access';

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: vi.fn(),
}));

const pg = new PgDialect();
const run = vi.mocked(withTenantAuthority);

function readReturning(rows: unknown[]) {
  const queries: ReturnType<typeof pg.sqlToQuery>[] = [];
  const writes = { insert: vi.fn(), update: vi.fn(), delete: vi.fn() };
  const tx = {
    ...writes,
    select: () => ({
      from: () => ({
        where: (where: Parameters<typeof pg.sqlToQuery>[0]) => {
          queries.push(pg.sqlToQuery(where));
          return { limit: () => Promise.resolve(rows) };
        },
      }),
    }),
  };
  run.mockImplementation(async (_authority, action) => action(tx as unknown as TenantTransaction));
  return { queries, writes };
}

const staff = (branchId: string | null = 'branch-1', role = 'staff') =>
  mintTestTenantAuthority('tenant-1', { userId: 'staff-1', role, branchId });

describe('canStaffChangeCase', () => {
  beforeEach(() => vi.resetAllMocks());

  it('admits the assignee with one read of the case-change scope and no lock or write', async () => {
    const { queries, writes } = readReturning([{ id: 'claim-1' }]);

    expect(await canStaffChangeCase(staff(), ' claim-1 ')).toBe(true);
    expect(queries).toHaveLength(1);
    expect(queries[0].params).toEqual(
      expect.arrayContaining(['tenant-1', 'claim-1', 'branch-1', 'staff-1'])
    );
    expect(queries[0].sql).toContain('"claim"."staffId" = $');
    expect(queries[0].sql).not.toContain('for ');
    for (const write of Object.values(writes)) expect(write).not.toHaveBeenCalled();
  });

  it('refuses a claim outside the scope (colleague, other branch, other tenant, unassigned)', async () => {
    readReturning([]);
    expect(await canStaffChangeCase(staff(), 'claim-1')).toBe(false);
  });

  it.each([
    ['a branch manager', staff('branch-1', 'branch_manager')],
    ['a member', staff(null, 'member')],
    ['no principal', mintTestTenantAuthority('tenant-1')],
  ])('refuses %s without a read', async (_label, authority) => {
    readReturning([{ id: 'claim-1' }]);
    expect(await canStaffChangeCase(authority, 'claim-1')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });

  it('refuses a blank claim id without a read', async () => {
    readReturning([{ id: 'claim-1' }]);
    expect(await canStaffChangeCase(staff(), '  ')).toBe(false);
    expect(run).not.toHaveBeenCalled();
  });
});
