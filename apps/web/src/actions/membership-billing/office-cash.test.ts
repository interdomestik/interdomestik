import { authorizedSession, type HarnessUser } from '@/test/safe-action-harness';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ authorize: vi.fn(), collect: vi.fn(), audit: vi.fn() }));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@interdomestik/domain-membership-billing/payment-port', async importOriginal => ({
  ...(await importOriginal<object>()),
  collectOfficeCash: mocks.collect,
}));

import { collectOfficeCash } from './office-cash';

const staff = { id: 'cashier-1', role: 'staff', tenantId: 'tenant-a', branchId: 'office-1' };
const request = {
  sale: {
    buyer: { memberUserId: 'member-1' },
    planVersionId: 'plan-version-1',
    termsVersion: 'terms-1',
    rateId: 'rate-1',
    amountMkdMinor: 123_450n,
    channel: 'cash',
    operationKey: 'operation-1',
  },
  fiscalSeries: 'SK-01',
  fiscalNumber: '0123',
};
const receipt = {
  id: 'payment-1',
  saleId: 'sale-1',
  documentSeries: 'OFFICE',
  documentNumber: 'sale-1',
  issuedAt: new Date('2026-12-17T10:00:00Z'),
};

function sessionWithAuthority(
  sessionUser: HarnessUser = staff,
  grant: { tenantId?: string; userId?: string; branchId?: string | null } = {}
) {
  const { session } = authorizedSession(sessionUser);
  return {
    session: {
      ...session,
      user: { ...session.user, accessTenantId: grant.tenantId ?? sessionUser.tenantId },
    },
    authority: mintTestTenantAuthority(grant.tenantId ?? sessionUser.tenantId, {
      userId: grant.userId ?? sessionUser.id,
      branchId: grant.branchId === undefined ? sessionUser.branchId : grant.branchId,
      role: sessionUser.role,
      purpose: 'session',
    }),
  };
}

describe('office cash collection action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(sessionWithAuthority());
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it('refuses an unauthenticated request', async () => {
    mocks.authorize.mockResolvedValue(null);
    expect(await collectOfficeCash(request)).toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it.each(['member', 'agent', 'branch_manager', 'tenant_admin', 'admin'])(
    'refuses the %s role even with a branch',
    async role => {
      mocks.authorize.mockResolvedValue(sessionWithAuthority({ ...staff, role }));
      expect(await collectOfficeCash(request)).toMatchObject({ success: false, code: 'FORBIDDEN' });
      expect(mocks.collect).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['a staff session without a branch', { ...staff, branchId: null }, {}],
    ['a split home and access tenant', staff, { tenantId: 'tenant-b' }],
    ['a different principal', staff, { userId: 'cashier-2' }],
    ['a different branch', staff, { branchId: 'office-2' }],
  ] as const)('refuses %s before collection', async (_reason, user, grant) => {
    mocks.authorize.mockResolvedValue(sessionWithAuthority(user, grant));
    expect(await collectOfficeCash(request)).toStrictEqual({
      success: false,
      error: 'Forbidden',
      code: 'FORBIDDEN',
    });
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it.each([
    { ...request, tenantId: 'tenant-b' },
    { ...request, sale: { ...request.sale, branchId: 'office-2' } },
    { ...request, sale: { ...request.sale, soldBy: 'cashier-2' } },
    { ...request, sale: { ...request.sale, role: 'admin' } },
    { ...request, sale: { ...request.sale, status: 'verified' } },
    { ...request, sale: { ...request.sale, currency: 'EUR' } },
    { ...request, sale: { ...request.sale, channel: 'bank_transfer' } },
    { ...request, sale: { ...request.sale, amountMkdMinor: 123_450 } },
    { ...request, sale: { ...request.sale, buyer: { leadId: 'a', memberUserId: 'b' } } },
    { ...request, fiscalNumber: 'contains a space' },
  ])('rejects input outside the collection contract at the action entry', async input => {
    expect(await collectOfficeCash(input)).toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.collect).not.toHaveBeenCalled();
  });

  it('calls Billing once per attempt with the same authority and unchanged replay inputs', async () => {
    const authorized = sessionWithAuthority();
    mocks.authorize.mockResolvedValue(authorized);
    mocks.collect.mockResolvedValue({ ok: true, receipt, sale: { private: 'sale internals' } });

    for (let attempt = 0; attempt < 2; attempt += 1) {
      expect(await collectOfficeCash(request)).toStrictEqual({ success: true, data: receipt });
      expect(mocks.collect).toHaveBeenCalledTimes(attempt + 1);
      expect(mocks.collect).toHaveBeenNthCalledWith(attempt + 1, authorized.authority, request);
    }
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('conceals an inaccessible buyer as not found and records the canonical refusal', async () => {
    mocks.collect.mockResolvedValue({ ok: false, code: 'not_found' });

    expect(await collectOfficeCash(request)).toStrictEqual({
      success: false,
      error: 'Not found',
      code: 'NOT_FOUND',
    });
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'action.refused',
        entityId: 'membershipBilling.collectOfficeCash',
        actorId: staff.id,
        metadata: { code: 'FORBIDDEN', basis: 'role', subject: { type: 'none' } },
      })
    );
  });

  it.each([
    ['forbidden', 'FORBIDDEN'],
    ['conflict', 'conflict'],
    ['CLOSED', 'CLOSED'],
    ['stale_offer', 'stale_offer'],
    ['stale_rate', 'stale_rate'],
    ['invalid', 'invalid'],
  ])('returns no receipt when Billing reports %s', async (billingCode, code) => {
    mocks.collect.mockResolvedValue({ ok: false, code: billingCode });
    expect(await collectOfficeCash(request)).toStrictEqual({
      success: false,
      code,
      error: code === 'FORBIDDEN' ? 'Forbidden' : 'Request failed',
    });
  });

  it('preserves canonical field issues returned by Billing', async () => {
    const issues = { operationKey: 'too_big' };
    mocks.collect.mockResolvedValue({ ok: false, code: 'invalid', issues });
    expect(await collectOfficeCash(request)).toStrictEqual({
      success: false,
      error: 'Invalid input',
      code: 'VALIDATION_ERROR',
      issues,
    });
  });
});
