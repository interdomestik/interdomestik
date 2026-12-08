import { authorizedSession, STAFF_A } from '@/test/safe-action-harness';
import { ROLES } from '@interdomestik/shared-auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  audit: vi.fn(),
  listDocuments: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-claims/claims/received-document-picker', async original => ({
  ...(await original<object>()),
  listReceivedDocumentOptions: mocks.listDocuments,
}));

import { readReceivedDocumentOptions } from './correspondence';

const input = { claimId: 'claim-fixture', after: 'document-before' };
const staff = authorizedSession(STAFF_A);

function expectRefusal(context: ReturnType<typeof authorizedSession>) {
  expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'action.refused',
      actorId: context.session.user.id,
      actorRole: context.session.user.role,
      entityId: 'staffClaims.readReceivedDocumentOptions',
      metadata: {
        code: 'FORBIDDEN',
        basis: 'role',
        subject: { type: 'claim', id: input.claimId },
      },
    })
  );
  expect(mocks.audit.mock.calls[0][0].authority).toBe(context.authority);
}

describe('received document options action', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(staff);
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it('refuses an unauthenticated request before reading document metadata', async () => {
    mocks.authorize.mockResolvedValue(null);

    await expect(readReceivedDocumentOptions(input)).resolves.toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    expect(mocks.listDocuments).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it.each([ROLES.member, ROLES.agent, ROLES.branch_manager, ROLES.admin, ROLES.tenant_admin])(
    'audits and refuses %s without a document lookup',
    async role => {
      const caller = authorizedSession({
        id: 'caller-fixture',
        role,
        tenantId: 'tenant-fixture',
        branchId: 'branch-fixture',
      });
      mocks.authorize.mockResolvedValue(caller);

      await expect(readReceivedDocumentOptions(input)).resolves.toMatchObject({
        success: false,
        code: 'FORBIDDEN',
      });
      expect(mocks.listDocuments).not.toHaveBeenCalled();
      expectRefusal(caller);
    }
  );

  it.each(['tenantId', 'accessTenantId', 'actorId', 'role', 'caseScopedAccessGrants'])(
    'rejects an extra %s before the lookup',
    async field => {
      await expect(
        readReceivedDocumentOptions({ ...input, [field]: 'unexpected-fixture' })
      ).resolves.toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
      expect(mocks.listDocuments).not.toHaveBeenCalled();
      expect(mocks.audit).not.toHaveBeenCalled();
    }
  );

  it('conceals an out-of-scope claim and records the refusal', async () => {
    mocks.listDocuments.mockResolvedValue({ ok: false, code: 'forbidden' });

    await expect(readReceivedDocumentOptions(input)).resolves.toMatchObject({
      success: false,
      code: 'NOT_FOUND',
    });
    expect(mocks.listDocuments).toHaveBeenCalledExactlyOnceWith(
      staff.session,
      staff.authority,
      input
    );
    expectRefusal(staff);
  });

  it.each([
    { label: 'empty', after: '' },
    { label: 'too long', after: 'd'.repeat(129) },
  ])('does not dispatch a $label cursor from an admitted staff session', async ({ after }) => {
    await expect(readReceivedDocumentOptions({ ...input, after })).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.listDocuments).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('returns the permitted page for the bound staff authority', async () => {
    const page = {
      documents: [{ id: 'document-fixture', name: 'receipt.pdf' }],
      nextCursor: 'next',
    };
    mocks.listDocuments.mockResolvedValue({ ok: true, ...page });

    await expect(readReceivedDocumentOptions(input)).resolves.toEqual({
      success: true,
      data: page,
    });
    expect(mocks.listDocuments).toHaveBeenCalledExactlyOnceWith(
      staff.session,
      staff.authority,
      input
    );
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
