import {
  authority,
  memberSession,
  mocks,
  operationId,
  ownedClaimContext,
} from './create.test-support';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemberSupportHandoffCore } from './create';

describe('createMemberSupportHandoffCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.db.select.mockReturnValue(mocks.selectChain);
    mocks.selectChain.from.mockImplementation(table =>
      table === mocks.supportHandoffs ? mocks.storedChain : mocks.selectChain
    );
    mocks.selectChain.where.mockReturnValue(mocks.selectChain);
    mocks.selectChain.orderBy.mockReturnValue(mocks.selectChain);
    mocks.selectChain.limit.mockResolvedValue([]);
    mocks.stored.mockResolvedValue([]);
    mocks.returning.mockResolvedValue([{ id: 'stored' }]);
  });

  it('rejects caller-supplied ownership and lifecycle fields before persistence', async () => {
    const result = await createMemberSupportHandoffCore({
      authority,
      input: {
        branchId: 'branch-client',
        message: 'Please call me about this claim.',
        operationId,
        subject: 'Need help',
      },
      session: memberSession(),
    });

    expect(result).toEqual({ error: 'Ownership fields are server-derived', success: false });
    expect(mocks.db.insert).not.toHaveBeenCalled();
  });

  it.each(['tenantId', 'memberId', 'staffId', 'actorId'])(
    'refuses an injected %s before looking up or writing a handoff',
    async field => {
      const result = await createMemberSupportHandoffCore(
        {
          authority,
          input: {
            [field]: 'outside-authority',
            message: 'Please call me about this claim.',
            operationId,
            subject: 'Need help',
          },
          session: memberSession(),
        },
        { logAuditEvent: mocks.logAuditEvent }
      );

      expect(result).toEqual({ error: 'Ownership fields are server-derived', success: false });
      expect(mocks.withTenantContext).not.toHaveBeenCalled();
      expect(mocks.db.select).not.toHaveBeenCalled();
      expect(mocks.db.insert).not.toHaveBeenCalled();
      expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    }
  );

  it('refuses without a session authority before any data access', async () => {
    const result = await createMemberSupportHandoffCore({
      authority: null,
      input: { message: 'Please call me about this claim.', operationId, subject: 'Need help' },
      session: memberSession(),
    });

    expect(result).toEqual({ error: 'Unauthorized', success: false });
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.db.insert).not.toHaveBeenCalled();
  });

  it('refuses non-member roles before any data access', async () => {
    const result = await createMemberSupportHandoffCore({
      authority,
      input: { message: 'Please call me about this claim.', operationId, subject: 'Need help' },
      session: memberSession({ role: 'staff' }),
    });

    expect(result).toEqual({ error: 'Unauthorized', success: false });
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
  });

  it('rejects linked claims that are not owned by the member in the tenant', async () => {
    mocks.selectChain.limit.mockResolvedValueOnce([]);

    const result = await createMemberSupportHandoffCore(
      {
        authority,
        input: {
          claimId: 'claim-foreign',
          message: 'Please review this claim with me.',
          operationId,
          subject: 'Claim support',
        },
        session: memberSession(),
      },
      { logAuditEvent: mocks.logAuditEvent }
    );

    expect(result).toEqual({
      error: 'Claim not found or access denied',
      success: false,
      code: undefined,
    });
    expect(result).toHaveProperty('targetRefused', 'claim-foreign');
    expect(mocks.eq).toHaveBeenCalledWith('claims.user_id', 'member-1');
    expect(mocks.withTenant).toHaveBeenCalledWith(
      'tenant-1',
      'claims.tenant_id',
      expect.any(Object)
    );
    expect(mocks.db.insert).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('fails closed when no branch can be derived for routing', async () => {
    mocks.selectChain.limit.mockResolvedValueOnce([]);

    const result = await createMemberSupportHandoffCore({
      authority,
      input: {
        message: 'Please route this support request to staff.',
        operationId,
        subject: 'Routing support',
      },
      session: memberSession({ branchId: null }),
    });

    expect(result).toEqual({
      error: 'Branch is required for support routing',
      success: false,
    });
    expect(mocks.db.insert).not.toHaveBeenCalled();
  });

  it.each([
    ['no source hint and no claim', {}, false, 'member_help'],
    ['no source hint and an owned claim', { claimId: 'claim-1' }, true, 'member_help'],
    [
      'a valid claim-detail hint and an owned claim',
      { claimId: 'claim-1', source: 'member_claim_detail', sourceClaimId: 'claim-1' },
      true,
      'member_claim_detail',
    ],
    [
      'a valid claim-detail hint without a claim',
      { source: 'member_claim_detail' },
      false,
      'member_help',
    ],
    [
      'a valid claim-detail hint without a source claim marker',
      { claimId: 'claim-1', source: 'member_claim_detail' },
      true,
      'member_help',
    ],
    [
      'a claim-detail hint for a different claim',
      { claimId: 'claim-1', source: 'member_claim_detail', sourceClaimId: 'claim-2' },
      true,
      'member_help',
    ],
    [
      'a forged source hint and an owned claim',
      { claimId: 'claim-1', source: 'admin_override', sourceClaimId: 'claim-1' },
      true,
      'member_help',
    ],
    [
      'a null source hint and an owned claim',
      { claimId: 'claim-1', source: null },
      true,
      'member_help',
    ],
  ])('derives source as %s', async (_name, sourceInput, hasOwnedClaim, expectedSource) => {
    if (hasOwnedClaim) {
      mocks.selectChain.limit.mockResolvedValueOnce([ownedClaimContext]);
    }

    const result = await createMemberSupportHandoffCore(
      {
        authority,
        input: {
          message: 'Please help me understand the next support step.',
          operationId,
          subject: 'Source tracking',
          ...sourceInput,
        },
        session: memberSession(),
      },
      { logAuditEvent: mocks.logAuditEvent }
    );

    expect(result.success).toBe(true);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        claimId: hasOwnedClaim ? 'claim-1' : null,
        source: expectedSource,
      })
    );
    expect(mocks.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({
          claimId: hasOwnedClaim ? 'claim-1' : null,
          source: expectedSource,
        }),
      })
    );
  });

  it('persists a governed handoff with server-derived ownership and risk signals', async () => {
    mocks.selectChain.limit.mockResolvedValueOnce([ownedClaimContext]);

    const result = await createMemberSupportHandoffCore(
      {
        authority,
        input: {
          claimId: 'claim-1',
          contactPreference: 'phone',
          message: 'Please help me understand the next step in this case.',
          operationId,
          subject: ' Need staff support ',
        },
        session: memberSession({ branchId: 'branch-session' }),
      },
      { logAuditEvent: mocks.logAuditEvent }
    );

    expect(result).toEqual({
      data: { id: `support_handoff_${operationId}` },
      success: true,
    });
    expect(mocks.withTenantContext.mock.calls[0][0]).toBe(authority);
    expect(mocks.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        branchId: 'branch-claim',
        claimId: 'claim-1',
        contactPreference: 'phone',
        id: `support_handoff_${operationId}`,
        memberId: 'member-1',
        source: 'member_help',
        status: 'open',
        subject: 'Need staff support',
        tenantId: 'tenant-1',
        trustRisk: 'high',
        urgency: 'critical',
      })
    );
    expect(mocks.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'support_handoff.created',
        actorId: 'member-1',
        entityId: `support_handoff_${operationId}`,
        metadata: expect.objectContaining({
          source: 'member_help',
        }),
      })
    );
  });
});
