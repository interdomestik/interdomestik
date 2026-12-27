import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  authorizeAs,
  compile,
  hoisted,
  makeTx,
  tenantOf,
} from './__tests__/getBranchDashboardV2Data.test-support';
import { getBranchDashboardV2Data } from './getBranchDashboardV2Data';

describe('getBranchDashboardV2Data branch-manager guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each([undefined, null, '', '   ', 'branch-b'])(
    'returns null before database access for an unusable or mismatched assignment (%j)',
    async branchId => {
      authorizeAs({ role: 'branch_manager', branchId, tenantId: 'tenant-a' });

      await expect(getBranchDashboardV2Data('branch-a')).resolves.toBeNull();
      expect(hoisted.scopeFilterMock).not.toHaveBeenCalled();
      expect(hoisted.captureExceptionMock).toHaveBeenCalledWith(expect.any(Error), {
        extra: { assignedBranchId: branchId?.trim(), branchId: 'branch-a' },
      });
    }
  );
});

describe('getBranchDashboardV2Data role allow-list', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  // Only the admin-portal roles (admin, super_admin, tenant_admin, branch_manager) pass; every
  // other role, a missing role included, is refused before any scope or tenant read.
  it.each(['member', 'user', 'agent', 'staff', 'promoter', 'auditor', 'global_support', ''])(
    'refuses role %j before any tenant read',
    async role => {
      authorizeAs({ role, tenantId: 'tenant-a', branchId: 'branch-a' });

      await expect(getBranchDashboardV2Data('branch-a')).resolves.toBeNull();
      expect(hoisted.scopeFilterMock).not.toHaveBeenCalled();
      expect(hoisted.delegateBranchOwnerMock).not.toHaveBeenCalled();
      expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
      expect(hoisted.branchFindFirstMock).not.toHaveBeenCalled();
    }
  );
});

describe('getBranchDashboardV2Data tenant scoping', () => {
  const branch = { id: 'branch-id-1', name: 'Branch One', code: 'b1', isActive: true };

  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.withTenantContextMock.mockImplementation(
      async (_ctx: unknown, cb: (tx: unknown) => unknown) => cb(makeTx())
    );
    hoisted.branchFindFirstMock.mockResolvedValue(branch);
    hoisted.readTenantCurrencyMock.mockResolvedValue('MKD');
    hoisted.lateWhere.mockReturnValue({ orderBy: hoisted.lateOrderBy });
    hoisted.lateOrderBy.mockReturnValue({ limit: hoisted.lateLimit });
    hoisted.lateLimit.mockResolvedValue([]);
  });

  function sessionAs(role: string, tenantId = 'tenant-session') {
    return authorizeAs({ role, tenantId });
  }

  it.each([[null], [undefined]])(
    'returns null for a super_admin when the branch owner is unresolved (%j) and reads no tenant',
    async owner => {
      const sessionAuthority = sessionAs('super_admin');
      hoisted.scopeFilterMock.mockReturnValue({ tenantId: null, isCrossTenantScope: true });
      hoisted.delegateBranchOwnerMock.mockResolvedValue(owner);

      await expect(getBranchDashboardV2Data('shared-code')).resolves.toBeNull();

      expect(hoisted.delegateBranchOwnerMock).toHaveBeenCalledWith(sessionAuthority, 'shared-code');
      expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
      expect(hoisted.readTenantCurrencyMock).not.toHaveBeenCalled();
    }
  );

  it('resolves the owner for a super_admin and reads the branch under that tenant', async () => {
    const sessionAuthority = sessionAs('super_admin');
    hoisted.scopeFilterMock.mockReturnValue({ tenantId: null, isCrossTenantScope: true });
    const ownerAuthority = mintTestTenantAuthority('tenant-owner');
    hoisted.delegateBranchOwnerMock.mockResolvedValue({
      branchId: 'branch-id-1',
      tenantId: 'tenant-owner',
      authority: ownerAuthority,
    });

    const data = await getBranchDashboardV2Data('b1');

    expect(data?.branch).toEqual({
      id: 'branch-id-1',
      name: 'Branch One',
      code: 'b1',
      isActive: true,
      currency: 'MKD',
    });
    const contexts = hoisted.withTenantContextMock.mock.calls.map(call => call[0]);
    expect(contexts.length).toBeGreaterThan(0);
    expect(contexts.every(ctx => ctx === ownerAuthority)).toBe(true);
    expect(hoisted.delegateBranchOwnerMock).toHaveBeenCalledWith(sessionAuthority, 'b1');
    expect(hoisted.readTenantCurrencyMock).toHaveBeenCalledWith('tenant-owner');

    const { where } = hoisted.branchFindFirstMock.mock.calls[0][0];
    const compiled = compile(where);
    expect(compiled.sql).toContain('"tenant_id"');
    // The resolved owner binds the exact branch row: tenant plus id, no id-or-code match.
    expect(compiled.sql).not.toContain(' or ');
    expect(compiled.sql).not.toContain('"code"');
    expect(compiled.params).toEqual(['tenant-owner', 'branch-id-1']);
  });

  it('never resolves a branch owner for a tenant-scoped role', async () => {
    const sessionAuthority = sessionAs('tenant_admin');
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });

    const data = await getBranchDashboardV2Data('b1');

    expect(data?.branch.id).toBe('branch-id-1');
    expect(hoisted.delegateBranchOwnerMock).not.toHaveBeenCalled();
    expect(hoisted.readTenantCurrencyMock).toHaveBeenCalledWith('tenant-session');
    const { where } = hoisted.branchFindFirstMock.mock.calls[0][0];
    const compiled = compile(where);
    // Tenant scopes still match id or code inside the session tenant.
    expect(compiled.sql).toContain(' or ');
    expect(compiled.sql).toContain('"code"');
    expect(compiled.params).toEqual(['tenant-session', 'b1', 'b1']);
    const contexts = hoisted.withTenantContextMock.mock.calls.map(call => call[0]);
    expect(contexts.every(ctx => ctx === sessionAuthority)).toBe(true);
    expect(contexts.every(ctx => tenantOf(ctx) === 'tenant-session')).toBe(true);
  });

  it('binds a branch manager to its assigned branch id, never a branch code', async () => {
    authorizeAs({ role: 'branch_manager', branchId: 'branch-id-1', tenantId: 'tenant-session' });
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });

    const data = await getBranchDashboardV2Data('branch-id-1');

    expect(data?.branch.id).toBe('branch-id-1');
    const { where } = hoisted.branchFindFirstMock.mock.calls[0][0];
    const compiled = compile(where);
    // The manager's assignment names one row: tenant plus id, no id-or-code match.
    expect(compiled.sql).not.toContain(' or ');
    expect(compiled.sql).not.toContain('"code"');
    expect(compiled.params).toEqual(['tenant-session', 'branch-id-1']);
    expect(data?.oldestLateCase).toBeNull();
  });

  it('asks for one late case, in deadline order with a stable tie-break', async () => {
    authorizeAs({ role: 'branch_manager', branchId: 'branch-id-1', tenantId: 'tenant-session' });
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });
    const oldest = { id: 'case-old', title: 'Oldest case' };
    hoisted.lateLimit.mockResolvedValue([oldest]);

    await expect(getBranchDashboardV2Data('branch-id-1')).resolves.toMatchObject({
      oldestLateCase: oldest,
    });
    const { sql, params } = compile(hoisted.lateWhere.mock.calls[0][0]);
    expect(sql).toContain('"claim"."tenant_id" =');
    expect(sql).toContain('"claim"."branch_id" =');
    expect(sql).toContain('"claim"."access_tenant_id" is null');
    expect(sql).toContain('"claim"."createdAt" <');
    expect(params).toEqual([
      'tenant-session',
      'branch-id-1',
      'tenant-session',
      'submitted',
      expect.any(String),
    ]);
    const order = hoisted.lateOrderBy.mock.calls[0].map(condition => compile(condition).sql);
    expect(order).toEqual(['"claim"."createdAt" asc', '"claim"."id" asc']);
    expect(hoisted.lateLimit).toHaveBeenCalledExactlyOnceWith(1);
  });

  it('sends a failed late-case read on a verified branch to recovery', async () => {
    authorizeAs({ role: 'branch_manager', branchId: 'branch-id-1', tenantId: 'tenant-session' });
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });
    const error = new Error('Read interrupted');
    hoisted.lateLimit.mockRejectedValue(error);

    await expect(getBranchDashboardV2Data('branch-id-1')).rejects.toThrow(
      'Branch dashboard read failed'
    );
    expect(hoisted.captureExceptionMock).toHaveBeenCalledWith(error, {
      extra: { branchId: 'branch-id-1' },
    });
  });

  it('returns null when the branch is not found inside the tenant context', async () => {
    sessionAs('tenant_admin');
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });
    hoisted.branchFindFirstMock.mockResolvedValue(undefined);

    await expect(getBranchDashboardV2Data('b-other-tenant')).resolves.toBeNull();
    expect(hoisted.readTenantCurrencyMock).not.toHaveBeenCalled();
  });

  it('falls back to EUR when the tenant currency is unavailable', async () => {
    sessionAs('tenant_admin');
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-session',
      isCrossTenantScope: false,
    });
    hoisted.readTenantCurrencyMock.mockResolvedValue(null);

    const data = await getBranchDashboardV2Data('b1');

    expect(data?.branch.currency).toBe('EUR');
  });

  it('returns null without reading a branch when a tenant-scoped session has no tenant', async () => {
    sessionAs('tenant_admin');
    hoisted.scopeFilterMock.mockReturnValue({ tenantId: null, isCrossTenantScope: false });

    await expect(getBranchDashboardV2Data('b1')).resolves.toBeNull();
    expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
    expect(hoisted.delegateBranchOwnerMock).not.toHaveBeenCalled();
  });

  it('fails closed when the role scope names a tenant other than the session authority', async () => {
    sessionAs('tenant_admin', 'tenant-session');
    hoisted.scopeFilterMock.mockReturnValue({
      tenantId: 'tenant-other',
      isCrossTenantScope: false,
    });

    await expect(getBranchDashboardV2Data('b1')).resolves.toBeNull();
    expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
  });

  it('returns null for an unauthenticated request before any tenant read', async () => {
    hoisted.authorizeSessionTenantMock.mockResolvedValue(null);

    await expect(getBranchDashboardV2Data('b1')).resolves.toBeNull();
    expect(hoisted.scopeFilterMock).not.toHaveBeenCalled();
    expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
  });
});
