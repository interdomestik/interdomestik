import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, type Mock } from 'vitest';

export function mockInformationRequestQuery(
  rows: unknown[],
  chainMethods: string[],
  captureWhere: Mock
): Record<string, unknown> {
  const query: Record<string, unknown> = {
    then: (resolve: (value: unknown) => unknown) => Promise.resolve(rows).then(resolve),
  };
  for (const method of chainMethods) query[method] = () => query;
  query.where = (predicate: unknown) => {
    captureWhere(predicate);
    return query;
  };
  return query;
}

export async function expectScopedClaimLockDenial({
  claimId,
  run,
  where,
  writeEffects,
}: {
  claimId: string;
  run: (authority: ReturnType<typeof mintTestTenantAuthority>) => Promise<unknown>;
  where: Mock;
  writeEffects: Mock[];
}): Promise<void> {
  const tenantId = 'active-tenant';
  await expect(run(mintTestTenantAuthority(tenantId))).resolves.toEqual({
    success: false,
    error: 'access_denied',
  });
  expect(where).toHaveBeenCalledOnce();
  expect(new PgDialect().sqlToQuery(where.mock.calls[0][0])).toMatchObject({
    sql: '("claim"."tenant_id" = $1 and "claim"."id" = $2)',
    params: [tenantId, claimId],
  });
  for (const write of writeEffects) expect(write).not.toHaveBeenCalled();
}
