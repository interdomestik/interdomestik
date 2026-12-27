import { readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  captureExceptionMock: vi.fn(),
  authorizeSessionTenantMock: vi.fn(),
  scopeFilterMock: vi.fn(),
  delegateBranchOwnerMock: vi.fn(),
  readTenantCurrencyMock: vi.fn(),
  withTenantContextMock: vi.fn(),
  branchFindFirstMock: vi.fn(),
  lateWhere: vi.fn(),
  lateOrderBy: vi.fn(),
  lateLimit: vi.fn(),
}));
export { hoisted };

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: hoisted.authorizeSessionTenantMock,
}));
vi.mock('@/features/admin/branches/server/branch-cash-metrics', () => ({
  getBranchCashPendingByAgent: vi.fn(),
  getBranchCashPendingCount: vi.fn(),
}));
vi.mock('@interdomestik/database/tenant-authority-context', async () => {
  const { isTenantAuthority } = await import('@interdomestik/database/tenant-authority');
  return {
    withTenantAuthority: (authority: unknown, callback: (tx: never) => unknown) => {
      if (!isTenantAuthority(authority)) throw new Error('Unrecognized tenant authority');
      return hoisted.withTenantContextMock(authority, callback);
    },
  };
});
vi.mock('@interdomestik/database/db', () => ({ db: {} }));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: hoisted.withTenantContextMock,
  delegateSuperAdminBranchOwner: hoisted.delegateBranchOwnerMock,
}));

vi.mock('@interdomestik/database/tenant-directory', () => ({
  readTenantCurrency: hoisted.readTenantCurrencyMock,
}));
vi.mock('@interdomestik/shared-auth', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/shared-auth')>()),
  ROLES: { agent: 'agent', branch_manager: 'branch_manager' },
  scopeFilter: hoisted.scopeFilterMock,
}));
vi.mock('@sentry/nextjs', () => ({
  captureException: hoisted.captureExceptionMock,
  withServerActionInstrumentation: vi.fn(
    async (_name: string, _options: unknown, action: () => Promise<unknown>) => action()
  ),
}));

import { PgDialect } from 'drizzle-orm/pg-core';

export function compile(where: unknown) {
  const dialect = new PgDialect();
  return dialect.sqlToQuery(where as Parameters<typeof dialect.sqlToQuery>[0]);
}

// What the session producer returns for a given role and tenant.
export function authorizeAs(user: { role: string; tenantId: string; branchId?: unknown }) {
  const authority = mintTestTenantAuthority(user.tenantId, {
    userId: 'user-1',
    role: user.role,
    branchId: typeof user.branchId === 'string' ? user.branchId : null,
  });
  hoisted.authorizeSessionTenantMock.mockResolvedValue({ session: { user }, authority });
  return authority;
}

export const tenantOf = (ctx: unknown) => readTenantAuthority(ctx as never).tenantId;

export function makeTx() {
  const result = [{ count: 0 }];
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = () => chain;
  chain.groupBy = () => chain;
  chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return {
    select: (selection: Record<string, unknown>) =>
      'title' in selection ? { from: () => ({ where: hoisted.lateWhere }) } : chain,
    query: {
      branches: { findFirst: hoisted.branchFindFirstMock },
      user: { findMany: vi.fn().mockResolvedValue([]) },
    },
  };
}
