import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { countStaffClaims, getStaffClaimsList } from './get-staff-claims-list';
import { resetStaffClaimsListMocks } from './get-staff-claims-list.test-support';

const { mocks, modules } = await vi.hoisted(async () => {
  const { createStaffClaimsListMocks, createStaffClaimsListModuleMocks } =
    await import('./get-staff-claims-list.test-support');
  const mocks = createStaffClaimsListMocks();
  return { mocks, modules: createStaffClaimsListModuleMocks(mocks) };
});

vi.mock('@interdomestik/database', () => modules.database);
vi.mock('@interdomestik/database/tenant-security', () => modules.tenantSecurity);
vi.mock('drizzle-orm', () => modules.drizzle);

const staffAuthority = mintTestTenantAuthority('office-tenant', {
  branchId: 'office-branch',
  purpose: 'session',
  role: 'staff',
  userId: 'office-actor',
});
const filters = {
  assignment: 'mine' as const,
  diasporaOrigin: 'all' as const,
  search: 'Acme',
  status: 'verification',
};

describe('staff queue paging and count', () => {
  beforeEach(() => {
    resetStaffClaimsListMocks(mocks);
    mocks.db.select.mockReset().mockReturnValue(mocks.countChain);
    mocks.countChain.where.mockResolvedValue([{ total: 41 }]);
  });

  it('counts under the same scope and filters as the list', async () => {
    mocks.db.select.mockReset().mockReturnValueOnce(mocks.claimChain);
    mocks.claimChain.limit.mockResolvedValueOnce([]);
    await getStaffClaimsList({ authority: staffAuthority, limit: 20, ...filters });
    const listScope = mocks.withTenant.mock.calls[0];

    mocks.db.select.mockReset().mockReturnValue(mocks.countChain);
    mocks.withTenant.mockClear();
    await expect(countStaffClaims({ authority: staffAuthority, ...filters })).resolves.toBe(41);

    expect(mocks.withTenant).toHaveBeenCalledExactlyOnceWith(...listScope);
    expect(mocks.withTenant).toHaveBeenCalledWith(
      'office-tenant',
      mocks.claims.tenantId,
      expect.objectContaining({
        conditions: expect.arrayContaining([
          { op: 'eq', left: mocks.claims.branchId, right: 'office-branch' },
          { op: 'eq', left: mocks.claims.staffId, right: 'office-actor' },
        ]),
      })
    );
    expect(mocks.countChain.where).toHaveBeenCalledExactlyOnceWith(
      mocks.withTenant.mock.results[0].value
    );
    expect(mocks.contexts).toEqual([staffAuthority, staffAuthority]);
  });

  it('takes tenant and branch only from the authority, never from the caller', async () => {
    const input = {
      authority: staffAuthority,
      branchId: 'other-branch',
      tenantId: 'other-tenant',
      staffId: 'other-staff',
    };

    await countStaffClaims(input as Parameters<typeof countStaffClaims>[0]);

    expect(mocks.withTenant).toHaveBeenCalledExactlyOnceWith(
      'office-tenant',
      mocks.claims.tenantId,
      expect.anything()
    );
    expect(JSON.stringify(mocks.withTenant.mock.calls)).not.toContain('other-');
  });

  it.each([
    { role: 'agent', branchId: 'office-branch' },
    { role: 'branch_manager', branchId: null },
  ])('counts nothing for a $role and opens no query', async principal => {
    const authority = mintTestTenantAuthority('office-tenant', {
      ...principal,
      purpose: 'session',
      userId: 'office-actor',
    });

    await expect(countStaffClaims({ authority })).resolves.toBeNull();

    expect(mocks.contexts).toEqual([]);
    expect(mocks.db.select).not.toHaveBeenCalled();
  });

  it('reads the next rows for page 2 with the same page size', async () => {
    mocks.db.select.mockReset().mockReturnValueOnce(mocks.claimChain);
    mocks.claimChain.limit.mockResolvedValueOnce([{ id: 'claim-21' }]);

    const result = await getStaffClaimsList({
      authority: staffAuthority,
      limit: 20,
      offset: 20,
    });

    expect(result?.map(claim => claim.id)).toEqual(['claim-21']);
    expect(mocks.claimChain.offset).toHaveBeenCalledExactlyOnceWith(20);
    expect(mocks.claimChain.limit).toHaveBeenCalledExactlyOnceWith(20);
  });

  it('starts at the first row when no offset is given', async () => {
    mocks.db.select.mockReset().mockReturnValueOnce(mocks.claimChain);
    mocks.claimChain.limit.mockResolvedValueOnce([]);

    await getStaffClaimsList({ authority: staffAuthority, limit: 20 });

    expect(mocks.claimChain.offset).toHaveBeenCalledExactlyOnceWith(0);
  });
});
