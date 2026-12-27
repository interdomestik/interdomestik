import { createRecordingTenantTransaction } from '@/test/recording-tenant-transaction';
import { claims, user } from '@interdomestik/database/schema';
import { and, eq, ilike } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, it, vi } from 'vitest';
import { readAdminClaimStats } from './getAdminClaimStats';

vi.mock('@interdomestik/database', async () => ({
  claims: (await import('@interdomestik/database/schema')).claims,
}));

it('uses the list predicate and claimant join when building the stage counts', async () => {
  const { tx, executed } = createRecordingTenantTransaction([[{ completed: 1 }]]);
  const context = {
    tenantId: 'tenant-A',
    role: 'branch_manager',
    branchId: 'branch-1',
    userId: 'bm',
  };
  const listWhere = and(
    eq(claims.tenantId, context.tenantId),
    eq(claims.branchId, context.branchId),
    ilike(user.email, '%ana%')
  )!;

  await expect(readAdminClaimStats(tx, context, listWhere)).resolves.toMatchObject({
    legal: 0,
    completed: 1,
  });

  expect(executed).toHaveLength(1);
  const [{ sql, params }] = executed;
  expect(sql).toContain('left join "user" on "claim"."userId" = "user"."id"');
  expect(sql.match(/ where (.*)$/s)?.[1]?.replace(/\$\d+/g, '?')).toBe(
    new PgDialect().sqlToQuery(listWhere).sql.replace(/\$\d+/g, '?')
  );
  expect(params.slice(-3)).toEqual(['tenant-A', 'branch-1', '%ana%']);
});
