import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const claimLimit = vi.fn();
  const from = vi.fn();
  const insert = vi.fn();
  const onConflictDoUpdate = vi.fn();
  const returning = vi.fn();
  const select = vi.fn();
  const withTenantContext = vi.fn();
  const values = vi.fn();
  const where = vi.fn();
  return {
    claimLimit,
    from,
    insert,
    onConflictDoUpdate,
    returning,
    select,
    withTenantContext,
    values,
    where,
  };
});

vi.mock('@interdomestik/database', () => ({
  and: (...conditions: unknown[]) => ({ conditions }),
  claimRecoveryNoFeeEvidence: {
    claimId: 'no_fee.claim_id',
    documentedAt: 'no_fee.documented_at',
    documentedById: 'no_fee.documented_by_id',
    id: 'no_fee.id',
    reason: 'no_fee.reason',
    reasonCode: 'no_fee.reason_code',
    tenantId: 'no_fee.tenant_id',
  },
  claims: {
    branchId: 'claim.branch_id',
    id: 'claim.id',
    staffId: 'claim.staff_id',
    tenantId: 'claim.tenant_id',
  },
  eq: (left: unknown, right: unknown) => ({ left, right }),
  noFeeEvidenceReasonCodes: ['no_recovery', 'not_billable_under_recovery_scope'],
  withTenantContext: mocks.withTenantContext,
}));

vi.mock('@interdomestik/database/tenant-security', () => ({
  withTenant: (tenantId: string, tenantColumn: unknown, condition: unknown) => ({
    condition,
    tenantColumn,
    tenantId,
  }),
}));

vi.mock('@interdomestik/shared-auth', () => ({
  ensureTenantId: (session: { user: { tenantId: string } }) => session.user.tenantId,
}));

import { saveNoFeeEvidenceCore } from './save-no-fee-evidence';

const session = {
  user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' },
};

const authority = mintTestTenantAuthority('tenant-1');

describe('saveNoFeeEvidenceCore', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.onConflictDoUpdate.mockImplementation(conflict => ({
      returning: () => mocks.returning(mocks.values.mock.calls.at(-1)?.[0], conflict),
    }));
    mocks.returning.mockResolvedValue([
      {
        claimId: 'claim-1',
        documentedAt: new Date('2026-03-14T09:00:00Z'),
        documentedById: 'staff-1',
        reason: 'member recovery only',
        reasonCode: 'no_recovery',
      },
    ]);
    mocks.claimLimit.mockResolvedValue([{ id: 'claim-1' }]);
    mocks.values.mockReturnValue({ onConflictDoUpdate: mocks.onConflictDoUpdate });
    mocks.insert.mockReturnValue({ values: mocks.values });
    mocks.where.mockReturnValue({ limit: mocks.claimLimit });
    mocks.from.mockReturnValue({ where: mocks.where });
    mocks.select.mockReturnValue({ from: mocks.from });
    mocks.withTenantContext.mockImplementation(async (_context, cb) =>
      cb({ insert: mocks.insert, select: mocks.select })
    );
  });

  it('upserts no-fee evidence after scoped staff claim access succeeds', async () => {
    const logAuditEvent = vi.fn();

    const result = await saveNoFeeEvidenceCore(
      {
        authority,
        claimId: 'claim-1',
        reason: 'member recovery only',
        reasonCode: 'no_recovery',
        session,
      },
      { logAuditEvent }
    );

    expect(result).toMatchObject({ success: true, data: { claimId: 'claim-1' } });
    expect(mocks.withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(mocks.select).toHaveBeenCalled();
    expect(mocks.insert).toHaveBeenCalled();
    const [insertValues, conflict] = mocks.returning.mock.calls[0];
    expect(insertValues).toMatchObject({
      tenantId: 'tenant-1',
      claimId: 'claim-1',
      documentedById: 'staff-1',
      reasonCode: 'no_recovery',
    });
    expect(conflict).toMatchObject({
      target: ['no_fee.tenant_id', 'no_fee.claim_id'],
      set: { reasonCode: 'no_recovery', documentedById: 'staff-1' },
    });
    expect(logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'claim.no_fee_evidence_saved',
        entityId: 'claim-1',
        authority,
      })
    );
    expect(logAuditEvent.mock.calls[0]![0].authority).toBe(authority);
  });

  it('rejects non-staff callers without touching the database', async () => {
    const result = await saveNoFeeEvidenceCore({
      authority,
      claimId: 'claim-1',
      reasonCode: 'no_recovery',
      session: { user: { ...session.user, role: 'agent' } },
    });

    expect(result).toEqual({ success: false, error: 'Unauthorized', data: undefined });
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
  });

  it('rejects staff without a tenant authority before any read or audited write', async () => {
    const logAuditEvent = vi.fn();

    const result = await saveNoFeeEvidenceCore(
      { authority: null, claimId: 'claim-1', reasonCode: 'no_recovery', session },
      { logAuditEvent }
    );

    expect(result).toEqual({ success: false, error: 'Unauthorized', data: undefined });
    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.select).not.toHaveBeenCalled();
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });

  it('refuses a claim missing from the tenant and branch scope without a write or audit', async () => {
    const logAuditEvent = vi.fn();
    mocks.claimLimit.mockResolvedValueOnce([]);

    const result = await saveNoFeeEvidenceCore(
      {
        authority,
        claimId: 'outside-claim',
        reasonCode: 'no_recovery',
        session: { user: { ...session.user, branchId: 'office-branch' } },
      },
      { logAuditEvent }
    );

    expect(result).toEqual({
      success: false,
      error: 'Claim not found or access denied',
      data: undefined,
    });
    expect(mocks.withTenantContext).toHaveBeenCalledExactlyOnceWith(
      authority,
      expect.any(Function)
    );
    expect(mocks.claimLimit).toHaveBeenCalledExactlyOnceWith(1);
    expect(mocks.where).toHaveBeenCalledExactlyOnceWith({
      tenantColumn: 'claim.tenant_id',
      tenantId: 'tenant-1',
      condition: {
        conditions: expect.arrayContaining([
          { left: 'claim.id', right: 'outside-claim' },
          { left: 'claim.branch_id', right: 'office-branch' },
        ]),
      },
    });
    expect(mocks.insert).not.toHaveBeenCalled();
    expect(logAuditEvent).not.toHaveBeenCalled();
  });
});
