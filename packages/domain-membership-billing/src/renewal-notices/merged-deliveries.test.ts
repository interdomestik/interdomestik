import type { TenantTransaction } from '@interdomestik/database';
import { membershipRenewalNotices, sponsorMailOutbox } from '@interdomestik/database/schema';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { projectBillingDeliveries } from './merged-deliveries';

function reader() {
  const query = vi.fn();
  const limit = vi.fn().mockResolvedValue([]);
  const tx = {
    select: () => ({
      from: (table: unknown) => ({
        where: (predicate: Parameters<PgDialect['sqlToQuery']>[0]) => {
          query(table, new PgDialect().sqlToQuery(predicate));
          return { orderBy: () => ({ limit }) };
        },
      }),
    }),
  } as unknown as TenantTransaction;
  return { tx, query, limit };
}

it.each([
  ['admin', 'access', 1],
  ['super_admin', 'access', 1],
  ['tenant_admin', 'access', 1],
  ['tenant_admin', 'home', 3],
] as const)('admits the correct source set for %s in %s', async (role, accessTenantId, count) => {
  const authority = mintTestTenantAuthority('home', {
    accessTenantId,
    userId: 'operator',
    role,
    purpose: 'session',
  });
  const { tx, query, limit } = reader();
  await projectBillingDeliveries(tx, authority, { status: 'unconfirmed', limit: 25 });
  expect(query).toHaveBeenCalledTimes(count);
  expect(query.mock.calls[0][0]).toBe(sponsorMailOutbox);
  expect(query.mock.calls[0][1]).toMatchObject({
    params: expect.arrayContaining([accessTenantId, 'renewal_notice']),
    sql: expect.stringContaining('"kind" <>'),
  });
  if (count === 3) {
    expect(query.mock.calls[1][0]).toBe(membershipRenewalNotices);
    expect(query.mock.calls[2][1].sql).toContain('"kind" =');
  }
  expect(limit.mock.calls).toEqual(Array.from({ length: count }, () => [26]));
});

it.each([
  ['staff', 'session'],
  ['tenant_admin', 'test'],
] as const)('refuses %s under %s authority before querying', async (role, purpose) => {
  const authority = mintTestTenantAuthority('home', { userId: 'operator', role, purpose });
  const { tx, query } = reader();
  await expect(
    projectBillingDeliveries(tx, authority, { status: 'failed', limit: 25 })
  ).rejects.toThrow();
  expect(query).not.toHaveBeenCalled();
});
