import { getAdminClaimsV2 } from '@/features/admin/claims/server/getAdminClaimsV2';
import { getVerificationRequests } from '@/features/admin/verification/server/queries/get-requests';
import { createRecordingTenantTransaction } from '@/test/recording-tenant-transaction';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, expectTypeOf, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  withTenantAuthorityMock: vi.fn(),
  withTenantContextMock: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  withTenantContext: hoisted.withTenantContextMock,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: hoisted.withTenantAuthorityMock,
}));

import { getAdminOverviewData, type AdminOverviewReadModel } from './get-admin-overview-data';

const ATTEMPT = {
  id: 'attempt-a',
  firstName: 'Test',
  lastName: 'Applicant',
  amount: 2000,
  currency: 'EUR',
  status: 'pending',
};
const CASE = { id: 'oldest-case-a', title: 'Oldest open case' };

const RESULTS = [
  // The verification preview completes before the other query builders enter Promise.all.
  [{ ...ATTEMPT, total: 2 }],
  [{ value: 5 }],
  [{ value: 4 }],
  [{ value: 2 }],
  [{ value: 1 }],
  [{ stage: 'submitted', count: 2 }],
  [{ branchId: 'branch-a', branchName: 'Branch A', count: 2 }],
  [{ ...CASE, total: 1 }],
];

function recordOverview(results: Array<unknown[] | Error> = [...RESULTS]) {
  const recording = createRecordingTenantTransaction(results);
  hoisted.withTenantAuthorityMock.mockImplementation(
    (_authority: unknown, run: (tx: typeof recording.tx) => unknown) => run(recording.tx)
  );
  return recording.executed;
}

function authorityFor(tenantId: string, role: string | null, userId: string | null = 'user-1') {
  return mintTestTenantAuthority(tenantId, userId ? { userId, role } : {});
}

describe('getAdminOverviewData tenant authority', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    recordOverview();
  });

  it.each(['admin', 'tenant_admin', 'super_admin'])(
    'reads the %s overview under the given authority only',
    async role => {
      const authority = authorityFor('tenant-a', role);

      await expect(getAdminOverviewData(authority)).resolves.toEqual({
        kpis: { totalMembers: 5, totalAgents: 4, totalActiveClaims: 2, claimsUpdatedLast24h: 1 },
        claimsByStage: [{ stage: 'submitted', count: 2 }],
        claimsByBranch: [{ branchId: 'branch-a', branchName: 'Branch A', count: 2 }],
        queueCounts: { unassignedClaims: 1, paymentVerification: 2 },
        oldestUnassignedClaim: CASE,
        verificationPreview: [ATTEMPT],
      });
      expect(hoisted.withTenantAuthorityMock).toHaveBeenCalledExactlyOnceWith(
        authority,
        expect.any(Function)
      );
      expect(hoisted.withTenantContextMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['tenant-a', 'tenant-b'],
    ['tenant-b', 'tenant-a'],
  ])('scopes every predicate to %s and never to %s', async (own, foreign) => {
    const executed = recordOverview();
    await getAdminOverviewData(authorityFor(own, 'admin'));

    expect(executed).toHaveLength(8);
    expect(executed[6]?.params.filter(param => param === own)).toHaveLength(2);
    for (const { params } of executed) {
      expect(params).toContain(own);
      expect(params).not.toContain(foreign);
    }
  });

  it('uses the linked list filters and probes one extra verification attempt without joining proofs', async () => {
    const tenantId = 'tenant-a';
    const authority = authorityFor(tenantId, 'admin');
    const executed = recordOverview();
    const overview = await getAdminOverviewData(authority);

    const claims = createRecordingTenantTransaction([[], [], [{ totalCount: 1 }]]);
    hoisted.withTenantContextMock.mockImplementation(
      (_context: unknown, run: (tx: typeof claims.tx) => unknown) => run(claims.tx)
    );
    const claimsList = await getAdminClaimsV2(
      { tenantId, userId: 'user-1', role: 'admin', branchId: null },
      { status: 'active', assigned: 'unassigned' }
    );
    expect(claimsList).toMatchObject({
      kind: 'ok',
      pagination: { totalCount: overview.queueCounts.unassignedClaims },
    });
    const oldestWhere = executed[7]?.sql.split(' where ')[1]?.split(' order by ')[0];
    expect(oldestWhere).toBe(claims.executed[2]?.sql.split(' where ')[1]);
    expect(executed[7]?.params).toEqual([...claims.executed[2]!.params, 1]);
    expect(executed[7]?.sql).toMatch(/order by "claim"\."createdAt" asc, "claim"\."id" asc/);
    expect(executed[7]?.sql).toContain('"claim"."staffId" is null');

    const verification = createRecordingTenantTransaction([
      [{ id: 'pending' }, { id: 'needs-info' }],
    ]);
    hoisted.withTenantAuthorityMock.mockImplementation(
      (_authority: unknown, run: (tx: typeof verification.tx) => unknown) => run(verification.tx)
    );
    const verificationList = await getVerificationRequests(
      { authority, tenantId, userRole: 'admin', scope: { branchId: null } },
      { view: 'queue' }
    );
    expect(verificationList).toHaveLength(Number(overview.queueCounts.paymentVerification));
    const [verificationQuery] = verification.executed;
    const listWhere = verificationQuery!.sql.slice(
      verificationQuery!.sql.lastIndexOf(' where '),
      verificationQuery!.sql.lastIndexOf(' order by ')
    );
    // The list binds the proof join parameters before the shared WHERE parameters.
    expect(executed[0]?.sql.replace(/\$\d+/g, '?')).toContain(listWhere.replace(/\$\d+/g, '?'));
    expect(executed[0]?.sql).not.toContain('"documents"');
    expect(executed[0]?.params).toEqual([tenantId, 'cash', 'pending', 'needs_info', 101, 3]);
    expect(verificationQuery?.params.slice(-5)).toEqual([
      tenantId,
      'cash',
      'pending',
      'needs_info',
      100,
    ]);
  });

  it.each([
    [100, 100],
    [101, '100+'],
  ])('returns the display count for %i matching attempts', async (value, displayCount) => {
    recordOverview([[{ ...ATTEMPT, total: value }], ...RESULTS.slice(1)]);

    const overview = await getAdminOverviewData(authorityFor('tenant-a', 'admin'));

    expectTypeOf<101>().not.toExtend<
      AdminOverviewReadModel['queueCounts']['paymentVerification']
    >();
    expect(overview.queueCounts.paymentVerification).toBe(displayCount);
  });

  it('returns no oldest case or payment rows for empty queues', async () => {
    recordOverview([[], ...RESULTS.slice(1, -1), []]);

    await expect(getAdminOverviewData(authorityFor('tenant-a', 'admin'))).resolves.toMatchObject({
      queueCounts: { unassignedClaims: 0, paymentVerification: 0 },
      oldestUnassignedClaim: null,
      verificationPreview: [],
    });
  });

  it.each([0, 7])('propagates queue query %i failure', async index => {
    const failure = new Error('Queue query failed');
    const results: Array<unknown[] | Error> = [...RESULTS];
    results[index] = failure;
    recordOverview(results);

    await expect(getAdminOverviewData(authorityFor('tenant-a', 'admin'))).rejects.toBe(failure);
  });

  it.each(['branch_manager', 'staff', 'agent', 'member', 'auditor', 'global_support', null])(
    'refuses a %s principal before opening a tenant transaction',
    async role => {
      await expect(getAdminOverviewData(authorityFor('tenant-a', role))).rejects.toThrow(
        'Forbidden: Tenant Overview'
      );
      expect(hoisted.withTenantAuthorityMock).not.toHaveBeenCalled();
    }
  );

  it('refuses an authority without a principal before opening a tenant transaction', async () => {
    await expect(getAdminOverviewData(authorityFor('tenant-a', null, null))).rejects.toThrow(
      'Forbidden: Tenant Overview'
    );
    expect(hoisted.withTenantAuthorityMock).not.toHaveBeenCalled();
  });
});
