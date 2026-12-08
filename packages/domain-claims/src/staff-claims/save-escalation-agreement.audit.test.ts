import {
  mocks,
  asBoundSession,
  createSession,
  mockAgreementSaveSelects,
  authority,
} from './save-escalation-agreement.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { saveClaimEscalationAgreementCore } from './save-escalation-agreement';

const validTerms = {
  claimId: 'claim-1',
  decisionNextStatus: 'negotiation',
  decisionReason: 'Member accepted commercial terms for negotiation.',
  feePercentage: 15,
  legalActionCapPercentage: 25,
  minimumFee: 25,
  paymentAuthorizationState: 'authorized',
  termsVersion: '2026-03-v1',
} as const;

describe('saveClaimEscalationAgreementCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.txSelect.mockReset();
    mocks.claimSelectChain.from.mockReturnValue(mocks.claimSelectChain);
    mocks.claimSelectChain.where.mockReturnValue(mocks.claimSelectChain);
    mocks.agreementSelectChain.from.mockReturnValue(mocks.agreementSelectChain);
    mocks.agreementSelectChain.where.mockReturnValue(mocks.agreementSelectChain);
  });

  it('records a commercial audit event when staff save recovery terms', async () => {
    const requestHeaders = new Headers({ 'user-agent': 'Vitest' });

    mockAgreementSaveSelects();

    const result = await saveClaimEscalationAgreementCore(
      {
        authority,
        claimId: 'claim-1',
        decisionNextStatus: 'negotiation',
        decisionReason: 'Member accepted commercial terms for negotiation.',
        feePercentage: 15,
        legalActionCapPercentage: 25,
        minimumFee: 25,
        paymentAuthorizationState: 'authorized',
        requestHeaders,
        session: createSession({ userId: 'staff-1', branchId: 'branch-1' }),
        termsVersion: '2026-03-v1',
      },
      { logAuditEvent: mocks.logAuditEvent }
    );

    expect(result.success).toBe(true);
    expect(mocks.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim.commercial_terms_saved',
        actorId: 'staff-1',
        actorRole: 'staff',
        entityId: 'claim-1',
        entityType: 'claim',
        headers: requestHeaders,
        authority,
        metadata: expect.objectContaining({
          decisionNextStatus: 'negotiation',
          decisionReason: 'Member accepted commercial terms for negotiation.',
          decisionType: 'accepted',
          feePercentage: 15,
          legalActionCapPercentage: 25,
          minimumFee: '25.00',
          paymentAuthorizationState: 'authorized',
          termsVersion: '2026-03-v1',
        }),
      })
    );
  });

  it('refreshes acceptance audit fields when staff resave an agreement', async () => {
    mockAgreementSaveSelects({
      agreements: [
        {
          acceptedAt: new Date('2026-03-11T09:00:00.000Z'),
          claimId: 'claim-1',
          decisionNextStatus: 'negotiation',
          decisionReason: 'Initial negotiation path was accepted.',
          feePercentage: 15,
          id: 'agreement-1',
          legalActionCapPercentage: 25,
          minimumFee: '25.00',
          paymentAuthorizationState: 'authorized',
          signedAt: new Date('2026-03-11T09:00:00.000Z'),
          termsVersion: '2026-03-v1',
        },
      ],
    });

    const result = await saveClaimEscalationAgreementCore({
      claimId: 'claim-1',
      decisionNextStatus: 'court',
      decisionReason: 'Member requested escalation directly into the court path.',
      feePercentage: 20,
      legalActionCapPercentage: 30,
      minimumFee: 40,
      paymentAuthorizationState: 'authorized',
      ...asBoundSession(createSession({ userId: 'staff-2', branchId: 'branch-1' })),
      termsVersion: '2026-03-v2',
    });

    expect(result.success).toBe(true);
    expect(mocks.txUpdateSet).toHaveBeenCalledWith(
      expect.objectContaining({
        acceptedAt: expect.any(Date),
        acceptedById: 'staff-2',
        decisionNextStatus: 'court',
        decisionReason: 'Member requested escalation directly into the court path.',
        feePercentage: 20,
        legalActionCapPercentage: 30,
        minimumFee: '40.00',
        paymentAuthorizationState: 'authorized',
        termsVersion: '2026-03-v2',
        updatedAt: expect.any(Date),
      })
    );
    expect(result.data).toMatchObject({
      claimId: 'claim-1',
      decisionNextStatus: 'court',
      decisionReason: 'Member requested escalation directly into the court path.',
      feePercentage: 20,
      legalActionCapPercentage: 30,
      minimumFee: '40.00',
      paymentAuthorizationState: 'authorized',
      signedAt: '2026-03-11T09:00:00.000Z',
      termsVersion: '2026-03-v2',
    });
    expect(result.data?.acceptedAt).not.toBe('2026-03-11T09:00:00.000Z');
  });

  it.each([
    { label: 'a staff session without tenant authority', role: 'staff', tenantAuthority: null },
    { label: 'a branch manager', role: 'branch_manager', tenantAuthority: authority },
  ])(
    'refuses $label before saving or auditing commercial terms',
    async ({ role, tenantAuthority }) => {
      await expect(
        saveClaimEscalationAgreementCore(
          {
            ...validTerms,
            authority: tenantAuthority,
            session: createSession({ userId: 'actor-1', branchId: 'branch-1', role }),
          },
          { logAuditEvent: mocks.logAuditEvent }
        )
      ).resolves.toEqual({ success: false, error: 'Unauthorized' });

      expect(mocks.db.transaction).not.toHaveBeenCalled();
      expect(mocks.appendEvent).not.toHaveBeenCalled();
      expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    }
  );

  it('refuses an out-of-scope claim before agreement reads, writes or audit', async () => {
    mocks.txSelect.mockReturnValueOnce(mocks.claimSelectChain);
    mocks.claimSelectChain.limit.mockResolvedValueOnce([]);

    await expect(
      saveClaimEscalationAgreementCore(
        {
          ...validTerms,
          authority,
          session: createSession({ userId: 'staff-1', branchId: 'branch-1' }),
        },
        { logAuditEvent: mocks.logAuditEvent }
      )
    ).resolves.toEqual({ success: false, error: 'Claim not found or access denied' });

    // Branch read scope narrowed to the assignee (staff_id = actor), read under the claim lock.
    expect(mocks.withTenant).toHaveBeenCalledExactlyOnceWith('tenant-1', mocks.claims.tenantId, {
      op: 'and',
      conditions: [
        {
          op: 'and',
          conditions: expect.arrayContaining([
            { op: 'eq', left: mocks.claims.id, right: validTerms.claimId },
            { op: 'eq', left: mocks.claims.branchId, right: 'branch-1' },
          ]),
        },
        { op: 'eq', left: mocks.claims.staffId, right: 'staff-1' },
      ],
    });
    expect(mocks.claimSelectChain.for).toHaveBeenCalledExactlyOnceWith('no key update');
    expect(mocks.claimSelectChain.where).toHaveBeenCalledTimes(1);
    expect(mocks.claimSelectChain.where.mock.calls[0][0]).toBe(
      mocks.withTenant.mock.results[0].value
    );
    expect(mocks.txSelect).toHaveBeenCalledTimes(1);
    expect(mocks.txInsert).not.toHaveBeenCalled();
    expect(mocks.txUpdate).not.toHaveBeenCalled();
    expect(mocks.appendEvent).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });
});
