import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getStaffClaimsList } from './get-staff-claims-list';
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

describe('staff claims list authority and history scope', () => {
  beforeEach(() => resetStaffClaimsListMocks(mocks));

  it.each([
    { role: 'agent', branchId: 'office-branch' },
    { role: 'branch_manager', branchId: null },
  ])('refuses a $role before opening the tenant context', async principal => {
    const authority = mintTestTenantAuthority('office-tenant', {
      ...principal,
      purpose: 'session',
      userId: 'office-actor',
    });

    await expect(getStaffClaimsList({ authority, limit: 20 })).resolves.toBeNull();

    expect(mocks.contexts).toEqual([]);
    expect(mocks.db.select).not.toHaveBeenCalled();
    expect(mocks.db.selectDistinctOn).not.toHaveBeenCalled();
  });

  it('reads the own-claim queue and its history under the same registered scope', async () => {
    const authority = mintTestTenantAuthority('office-tenant', {
      branchId: 'office-branch',
      purpose: 'session',
      role: 'staff',
      userId: 'office-actor',
    });
    const input = {
      authority,
      assignment: 'mine' as const,
      limit: 20,
      branchId: 'other-branch',
      staffId: 'other-staff',
      tenantId: 'other-tenant',
    };
    mocks.claimChain.limit.mockResolvedValueOnce([{ id: 'office-claim' }]);

    const result = await getStaffClaimsList(input);

    expect(result?.map(claim => claim.id)).toEqual(['office-claim']);
    expect(mocks.contexts).toHaveLength(1);
    expect(mocks.contexts[0]).toBe(authority);
    expect(mocks.withTenant).toHaveBeenCalledTimes(2);
    expect(mocks.withTenant).toHaveBeenNthCalledWith(1, 'office-tenant', mocks.claims.tenantId, {
      op: 'and',
      conditions: expect.arrayContaining([
        { op: 'eq', left: mocks.claims.branchId, right: 'office-branch' },
        { op: 'eq', left: mocks.claims.staffId, right: 'office-actor' },
      ]),
    });
    expect(mocks.withTenant).toHaveBeenNthCalledWith(
      2,
      'office-tenant',
      mocks.claimStageHistory.tenantId,
      {
        op: 'and',
        conditions: expect.arrayContaining([
          { op: 'inArray', column: mocks.claimStageHistory.claimId, values: ['office-claim'] },
        ]),
      }
    );
    expect(mocks.claimChain.where).toHaveBeenCalledExactlyOnceWith(
      mocks.withTenant.mock.results[0].value
    );
    expect(mocks.historyChain.where).toHaveBeenCalledExactlyOnceWith(
      mocks.withTenant.mock.results[1].value
    );
  });
});
