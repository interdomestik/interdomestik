import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { buildCommercialHandlingScopeSnapshot } from './commercial-handling-scope';
import { createClaimRow } from './get-staff-claim-detail.test-support';

const mocks = await vi.hoisted(async () => {
  const {
    agreementColumns,
    claimsColumns,
    createDatabaseMock,
    createDatabaseOperators,
    createTenantSecurityMock,
    createMatterAllowanceMock,
    userColumns,
  } = await import('./get-staff-claim-detail.test-support');
  const claimChain = {
    from: vi.fn(),
    leftJoin: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
  };

  const agentChain = {
    from: vi.fn(),
    where: vi.fn(),
    limit: vi.fn(),
  };

  return {
    claimChain,
    agentChain,
    databaseMock: () => createDatabaseMock(mocks.db, mocks),
    tenantSecurityMock: () => createTenantSecurityMock(mocks.withTenant),
    matterAllowanceMock: () => createMatterAllowanceMock(mocks.getMatterAllowanceVisibility),
    db: { select: vi.fn() },
    getMatterAllowanceVisibility: vi.fn(),
    withTenantContext: vi.fn((_context: unknown, action: (tx: unknown) => unknown) =>
      action(mocks.db)
    ),
    claims: claimsColumns,
    claimEscalationAgreements: agreementColumns,
    user: userColumns,
    ...createDatabaseOperators(vi.fn),
  };
});

vi.mock('@interdomestik/database', mocks.databaseMock);

vi.mock('@interdomestik/database/tenant-security', mocks.tenantSecurityMock);

vi.mock('./matter-allowance', mocks.matterAllowanceMock);

const resolveStaffClaimReader = vi.hoisted(() => vi.fn());
vi.mock('./reader-policy', () => ({ resolveStaffClaimReader }));
import { getStaffClaimDetail as readStaffClaimDetail } from './get-staff-claim-detail';
import { grantedStaffReader } from './staff-claim-reader.test-support';

const getStaffClaimDetail = grantedStaffReader(resolveStaffClaimReader, readStaffClaimDetail);
const authorities = {
  'tenant-ks': mintTestTenantAuthority('tenant-ks'),
  'tenant-mk': mintTestTenantAuthority('tenant-mk'),
};

describe('getStaffClaimDetail', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.select.mockReset();
    mocks.db.select.mockReturnValueOnce(mocks.claimChain).mockReturnValueOnce(mocks.agentChain);
    mocks.getMatterAllowanceVisibility.mockResolvedValue(null);
    mocks.claimChain.from.mockReturnValue(mocks.claimChain);
    mocks.claimChain.leftJoin.mockReturnValue(mocks.claimChain);
    mocks.claimChain.where.mockReturnValue(mocks.claimChain);
    mocks.agentChain.from.mockReturnValue(mocks.agentChain);
    mocks.agentChain.where.mockReturnValue(mocks.agentChain);
  });

  it('reads nothing when the authority grants no staff claim reader', async () => {
    resolveStaffClaimReader.mockReturnValue(null);

    await expect(
      readStaffClaimDetail({ authority: authorities['tenant-ks'], claimId: 'claim-1' })
    ).resolves.toBeNull();
    expect(resolveStaffClaimReader).toHaveBeenCalledWith(authorities['tenant-ks']);
    expect(mocks.db.select).not.toHaveBeenCalled();
  });

  it('returns member and claim details for tenant', async () => {
    mocks.claimChain.limit.mockResolvedValue([
      createClaimRow({
        status: 'submitted',
        updatedAt: new Date('2026-01-02T00:00:00Z'),
        createdAt: new Date('2026-01-01T00:00:00Z'),
        agentId: 'agent-1',
        agentName: 'Agent One',
        agreementDecisionNextStatus: 'court',
        agreementDecisionReason: 'Strong liability record and member approval captured.',
        agreementFeePercentage: 15,
        agreementLegalActionCapPercentage: 25,
        agreementSuccessFeeRecoveredAmount: '1000.00',
        agreementSuccessFeeCurrencyCode: 'EUR',
        agreementSuccessFeeAmount: '150.00',
        agreementSuccessFeeCollectionMethod: 'payment_method_charge',
        agreementSuccessFeeDeductionAllowed: false,
        agreementSuccessFeeHasStoredPaymentMethod: true,
        agreementSuccessFeeResolvedAt: new Date('2026-03-12T09:30:00Z'),
        agreementSuccessFeeSubscriptionId: 'sub-1',
        agreementSignedAt: new Date('2026-03-11T09:00:00Z'),
        agreementAcceptedAt: new Date('2026-03-11T09:00:00Z'),
      }),
    ]);
    mocks.agentChain.limit.mockResolvedValue([{ id: 'agent-1', name: 'Agent One' }]);
    mocks.getMatterAllowanceVisibility.mockResolvedValueOnce({
      allowanceTotal: 2,
      consumedCount: 1,
      remainingCount: 1,
      windowStart: new Date('2026-01-01T00:00:00Z'),
      windowEnd: new Date('2026-12-31T23:59:59Z'),
    });

    const result = await getStaffClaimDetail({
      staffId: 'staff-1',
      authority: authorities['tenant-ks'],
      claimId: 'claim-1',
    });

    expect(mocks.withTenant).toHaveBeenCalledWith(
      'tenant-ks',
      mocks.claims.tenantId,
      expect.any(Object)
    );
    expect(result?.claim.claimNumber).toBe('KS-0001');
    expect(result?.claim.title).toBe('Broken windscreen');
    expect(mocks.db.select).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ title: mocks.claims.title })
    );
    expect(result?.member.membershipNumber).toBe('MEM-001');
    expect(result?.agent?.name).toBe('Agent One');
    expect(mocks.getMatterAllowanceVisibility).toHaveBeenCalledWith({
      tx: mocks.db,
      tenantId: 'tenant-ks',
      userId: 'member-1',
    });
    expect((result as { matterAllowance?: unknown } | null)?.matterAllowance).toEqual({
      allowanceTotal: 2,
      consumedCount: 1,
      remainingCount: 1,
      windowStart: '2026-01-01T00:00:00.000Z',
      windowEnd: '2026-12-31T23:59:59.000Z',
    });
    expect(
      (result as { acceptedRecoveryPrerequisites?: unknown } | null)?.acceptedRecoveryPrerequisites
    ).toEqual({
      agreementReady: true,
      canMoveForward: true,
      collectionPathReady: true,
      commercialScope: buildCommercialHandlingScopeSnapshot({
        claimCategory: 'vehicle',
      }),
      isAcceptedRecoveryDecision: true,
    });
    expect(result?.commercialAgreement).toMatchObject({
      decisionNextStatus: 'court',
      decisionReason: 'Strong liability record and member approval captured.',
      feePercentage: 15,
      minimumFee: '25.00',
      legalActionCapPercentage: 25,
      paymentAuthorizationState: 'authorized',
      termsVersion: '2026-03-v1',
    });
    expect(result?.successFeeCollection).toMatchObject({
      recoveredAmount: '1000.00',
      currencyCode: 'EUR',
      feeAmount: '150.00',
      collectionMethod: 'payment_method_charge',
      deductionAllowed: false,
      hasStoredPaymentMethod: true,
      invoiceDueAt: null,
      subscriptionId: 'sub-1',
    });
  });

  it('keeps accepted recovery prerequisites incomplete when the agreement is missing a signature timestamp', async () => {
    mocks.claimChain.limit.mockResolvedValue([createClaimRow()]);
    mocks.agentChain.limit.mockResolvedValue([]);

    const result = await getStaffClaimDetail({
      staffId: 'staff-1',
      authority: authorities['tenant-ks'],
      claimId: 'claim-1',
    });

    expect(result?.commercialAgreement).toBeNull();
    expect(
      (result as { acceptedRecoveryPrerequisites?: unknown } | null)?.acceptedRecoveryPrerequisites
    ).toEqual({
      agreementReady: false,
      canMoveForward: false,
      collectionPathReady: false,
      commercialScope: buildCommercialHandlingScopeSnapshot({
        claimCategory: 'vehicle',
      }),
      isAcceptedRecoveryDecision: true,
    });
    expect((result as { recoveryDecision?: unknown } | null)?.recoveryDecision).toEqual(
      expect.objectContaining({
        status: 'accepted',
        explanation: 'Clear insurer path and viable monetary recovery.',
        declineReasonCode: null,
        staffLabel: 'Accepted for staff-led recovery',
      })
    );
  });

  it('surfaces the launch-scope restriction for guidance-only matters on staff detail reads', async () => {
    mocks.claimChain.limit.mockResolvedValue([
      createClaimRow({
        claimCategory: 'travel',
        agreementDecisionReason: 'Legacy staff acceptance recorded before scope enforcement.',
        agreementSuccessFeeRecoveredAmount: '1000.00',
        agreementSuccessFeeCurrencyCode: 'EUR',
        agreementSuccessFeeAmount: '150.00',
        agreementSuccessFeeCollectionMethod: 'payment_method_charge',
        agreementSuccessFeeDeductionAllowed: false,
        agreementSuccessFeeHasStoredPaymentMethod: true,
        agreementSuccessFeeResolvedAt: new Date('2026-03-14T12:00:00Z'),
        agreementSuccessFeeSubscriptionId: 'sub-1',
        agreementSignedAt: new Date('2026-03-14T09:00:00Z'),
      }),
    ]);
    mocks.agentChain.limit.mockResolvedValue([]);

    const result = await getStaffClaimDetail({
      staffId: 'staff-1',
      authority: authorities['tenant-ks'],
      claimId: 'claim-1',
    });

    expect(result?.acceptedRecoveryPrerequisites).toEqual({
      agreementReady: true,
      canMoveForward: false,
      collectionPathReady: true,
      commercialScope: buildCommercialHandlingScopeSnapshot({
        claimCategory: 'travel',
      }),
      isAcceptedRecoveryDecision: true,
    });
  });

  it('returns null when claim is outside tenant scope', async () => {
    mocks.claimChain.limit.mockResolvedValue([]);

    const result = await getStaffClaimDetail({
      staffId: 'staff-9',
      authority: authorities['tenant-mk'],
      claimId: 'claim-9',
    });

    expect(result).toBeNull();
  });

  it('scopes unbranched staff detail reads to assigned-or-unassigned claims', async () => {
    mocks.claimChain.limit.mockResolvedValue([]);

    const result = await getStaffClaimDetail({
      staffId: 'staff-9',
      authority: authorities['tenant-mk'],
      claimId: 'claim-9',
    });

    expect(result).toBeNull();
    expect(mocks.eq).toHaveBeenCalledWith('claims.staff_id', 'staff-9');
  });

  it('scopes branch detail reads to the caller branch before returning data', async () => {
    mocks.claimChain.limit.mockResolvedValue([]);

    const result = await getStaffClaimDetail({
      branchId: 'branch-2',
      staffId: 'staff-9',
      authority: authorities['tenant-mk'],
      claimId: 'claim-9',
    });

    expect(result).toBeNull();
    expect(mocks.eq).toHaveBeenCalledWith('claims.branch_id', 'branch-2');
    expect(mocks.getMatterAllowanceVisibility).not.toHaveBeenCalled();
  });
});
