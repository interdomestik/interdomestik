import { authorizedSession } from '@/test/safe-action-harness';
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handleE2EBranchOperation } from './_core';

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  execute: vi.fn(),
  setting: vi.fn(),
  active: vi.fn(),
  values: vi.fn(),
  set: vi.fn(),
  where: vi.fn(),
  returning: vi.fn(),
}));

vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transaction,
}));

const tenantId = 'tenant_ks';
const { authority } = authorizedSession({ id: 'admin-ks', role: 'admin', tenantId });
const context = { authority, tenantId };
const input = {
  action: 'create',
  name: 'Test Branch',
  code: 'TEST',
  expectedTenant: tenantId,
} as const;
const dialect = new PgDialect();

describe('E2E branch mutations in the authenticated tenant', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.execute.mockResolvedValue([]);
    mocks.setting.mockResolvedValue(undefined);
    mocks.active.mockResolvedValue([{ id: 'existing' }]);
    mocks.values.mockResolvedValue(undefined);
    mocks.set.mockReturnValue({ where: mocks.where });
    mocks.where.mockReturnValue({ returning: mocks.returning });
    mocks.returning.mockResolvedValue([{ id: 'branch-ks' }]);
    mocks.transaction.mockImplementation((_authority, callback) =>
      callback({
        execute: mocks.execute,
        query: {
          tenantSettings: { findFirst: mocks.setting },
          branches: { findMany: mocks.active },
        },
        insert: () => ({ values: mocks.values }),
        update: () => ({ set: mocks.set }),
      })
    );
  });

  it('refuses a second active branch and reads policy only after taking the tenant lock', async () => {
    expect(await handleE2EBranchOperation(input, context)).toMatchObject({
      success: false,
      code: 'single_branch_limit',
    });
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
    expect(mocks.transaction).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(dialect.sqlToQuery(mocks.execute.mock.calls[0][0])).toMatchObject({
      sql: 'select pg_advisory_xact_lock(hashtextextended($1, 0))',
      params: ['pilot-single-active-branch:tenant_ks'],
    });
    expect(mocks.execute.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.setting.mock.invocationCallOrder[0]
    );
    expect(dialect.sqlToQuery(mocks.active.mock.calls[0][0].where).params).toEqual([
      'tenant_ks',
      true,
    ]);
    expect(mocks.values).not.toHaveBeenCalled();
  });

  it('allows a first active branch inside the same locked transaction', async () => {
    mocks.active.mockResolvedValue([]);
    expect(await handleE2EBranchOperation(input, context)).toMatchObject({ success: true });
    expect(mocks.execute.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.active.mock.invocationCallOrder[0]
    );
    expect(mocks.active.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.values.mock.invocationCallOrder[0]
    );
    expect(mocks.values).toHaveBeenCalledWith(
      expect.objectContaining({
        tenantId: 'tenant_ks',
        isActive: true,
      })
    );
  });

  it('preserves multi-branch E2E seed opt-in', async () => {
    mocks.setting.mockResolvedValue({ value: { enabled: true } });
    expect(await handleE2EBranchOperation(input, context)).toMatchObject({ success: true });
    expect(mocks.active).not.toHaveBeenCalled();
    expect(mocks.values).toHaveBeenCalledTimes(1);
  });

  it.each([false, 'true', undefined])(
    'does not accept a malformed or disabled opt-in (%s)',
    async enabled => {
      mocks.setting.mockResolvedValue({ value: { enabled } });
      expect(await handleE2EBranchOperation(input, context)).toMatchObject({
        code: 'single_branch_limit',
      });
      expect(mocks.values).not.toHaveBeenCalled();
    }
  );

  it('permits an explicitly inactive branch while retaining the lock', async () => {
    expect(await handleE2EBranchOperation({ ...input, isActive: false }, context)).toMatchObject({
      success: true,
    });
    expect(mocks.execute).toHaveBeenCalledTimes(1);
    expect(mocks.execute.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.values.mock.invocationCallOrder[0]
    );
    expect(mocks.values).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
  });

  it('renames only the branch matching the code in the session tenant', async () => {
    const rename = { action: 'update', code: input.code, name: 'New name' } as const;
    expect(await handleE2EBranchOperation(rename, context)).toEqual({ success: true });
    expect(mocks.transaction).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(mocks.set).toHaveBeenCalledWith({ name: 'New name' });
    expect(dialect.sqlToQuery(mocks.where.mock.calls[0][0])).toEqual({
      sql: '("branches"."tenant_id" = $1 and "branches"."code" = $2)',
      params: [tenantId, input.code],
      typings: ['none', 'none'],
    });
  });

  it('returns not found when the tenant-scoped update matches no branch', async () => {
    mocks.returning.mockResolvedValue([]);
    expect(
      await handleE2EBranchOperation(
        { action: 'update', code: 'FOREIGN', name: 'New name' },
        context
      )
    ).toMatchObject({ code: 'NOT_FOUND' });
  });
});
