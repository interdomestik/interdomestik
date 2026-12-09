import { authorizedSession, MEMBER_A, STAFF_A } from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listAuditLog } from './audit-log';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  getSession: vi.fn(),
  audit: vi.fn(),
  list: vi.fn(),
  transact: vi.fn(),
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock('@/lib/auth.server', () => ({ getCachedSession: mocks.getSession }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.transact,
}));
vi.mock('@/features/admin/audit-log/server/list-audit-log', () => ({
  AUDIT_LOG_PAGE_SIZE: 50,
  listTenantAuditLog: mocks.list,
}));

describe('auditLog.list action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.audit.mockResolvedValue({ ok: true });
    mocks.transact.mockImplementation((_authority, work) => work({ tx: true }));
    mocks.list.mockResolvedValue({ items: [], cursor: null, actions: [] });
  });

  it.each([
    MEMBER_A,
    STAFF_A,
    { ...STAFF_A, role: 'branch_manager', branchId: 'branch-a' },
    { ...STAFF_A, role: 'agent' },
    { ...STAFF_A, role: 'super_admin' },
  ])('refuses $role before any read', async user => {
    mocks.authorize.mockResolvedValue(authorizedSession(user));
    await expect(listAuditLog({ limit: 10 })).resolves.toMatchObject({
      success: false,
      code: 'FORBIDDEN',
    });
    expect(mocks.transact).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it.each(['admin', 'tenant_admin'])(
    'reads %s the page inside their own tenant authority',
    async role => {
      const admitted = authorizedSession({ ...STAFF_A, role });
      mocks.authorize.mockResolvedValue(admitted);
      await expect(
        listAuditLog({ limit: 10, action: 'claim.status_changed', from: '2026-12-01' })
      ).resolves.toMatchObject({ success: true });
      expect(mocks.transact).toHaveBeenCalledExactlyOnceWith(
        admitted.authority,
        expect.any(Function)
      );
      expect(mocks.list).toHaveBeenCalledExactlyOnceWith(
        { tx: true },
        { limit: 10, action: 'claim.status_changed', from: '2026-12-01' }
      );
    }
  );

  it.each([
    { limit: 51 },
    { limit: 10, tenantId: 'tenant-b' },
    { limit: 10, from: '2026-13-45' },
    { limit: 10, from: 'yesterday' },
    { limit: 10, action: "x'; drop table audit_log" },
    { limit: 10, cursor: { createdAt: 'nope', id: 'a' } },
    { limit: 10, cursor: { createdAt: '2026-12-01T08:00:00.123456Z', id: '' } },
  ])('refuses malformed input %j', async input => {
    mocks.authorize.mockResolvedValue(authorizedSession({ ...STAFF_A, role: 'tenant_admin' }));
    await expect(listAuditLog(input as never)).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.list).not.toHaveBeenCalled();
  });
});
