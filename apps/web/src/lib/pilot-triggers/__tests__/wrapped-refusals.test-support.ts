import { MissingTenantError } from '@interdomestik/shared-auth';
import { expect, vi } from 'vitest';

import { runtimeRole } from '../../../../../../packages/database/test/exchange-rates.fixture';
import { addUser, auditRows, MK, sessionOf, type Admin } from './seed.test-support';

type Authorize = typeof import('@/lib/tenant-authority.server').authorizeSessionTenant;

function caller(id: string, role: string): Awaited<ReturnType<Authorize>> {
  return {
    session: { user: { id, role, tenantId: MK } },
    authority: sessionOf(id, MK, role),
  } as NonNullable<Awaited<ReturnType<Authorize>>>;
}

async function requestWithOneRow(
  admin: Admin,
  {
    actorId,
    operation,
    claimId,
    code,
  }: { actorId: string; operation: string; claimId: string; code: string },
  request: () => Promise<unknown>,
  answer: unknown
) {
  const read = () => auditRows(admin, 'action.refused');
  const previous = new Set((await read()).map(row => row.id));
  expect(await request()).toEqual(answer);
  const added = (await read()).filter(row => !previous.has(row.id));
  expect(added).toEqual([
    expect.objectContaining({
      tenant_id: MK,
      actor_id: actorId,
      entity_id: operation,
      metadata: expect.objectContaining({ code, subject: { type: 'claim', id: claimId } }),
    }),
  ]);
}

export async function proveWrappedRefusals(admin: Admin) {
  const { authorizeSessionTenant } = await import('@/lib/tenant-authority.server');
  const auth = vi.mocked(authorizeSessionTenant);
  const { unassignOwnerAction } =
    await import('@/features/admin/claims/actions/ops-assignment-action');
  const { createMemberSupportHandoff } = await import('@/actions/support-handoffs/create');
  const { updateDraftClaim } = await import('@/actions/claims.core');

  await addUser(admin, 'other-mk', MK, 'member');
  await addUser(admin, 'admin-mk', MK, 'tenant_admin');
  auth.mockResolvedValue(caller('other-mk', 'member'));
  await requestWithOneRow(
    admin,
    {
      actorId: 'other-mk',
      operation: 'adminClaims.unassignOwner',
      claimId: 'case-mk',
      code: 'FORBIDDEN',
    },
    () => unassignOwnerAction('case-mk', 'en'),
    { success: false, error: 'Unauthorized' }
  );

  auth.mockResolvedValue(caller('admin-mk', 'tenant_admin'));
  await requestWithOneRow(
    admin,
    {
      actorId: 'admin-mk',
      operation: 'adminClaims.unassignOwner',
      claimId: 'case-ks',
      code: 'NOT_FOUND',
    },
    () => unassignOwnerAction('case-ks', 'en'),
    { success: false, error: 'Claim not found or access denied' }
  );

  auth.mockResolvedValue(caller('other-mk', 'member'));
  const handoff = (claimId: string) =>
    createMemberSupportHandoff({
      claimId,
      writtenAs: 'other-mk',
      sourceClaimId: '',
      source: 'member_help',
      operationId: '0b8f2f8e-2f43-4c55-9a53-0a3c5a6d7e81',
      contactPreference: 'staff_reply',
      subject: 'Case help',
      message: 'Could you review this case?',
    });
  const deniedHandoff = {
    success: false,
    code: 'VALIDATION_ERROR',
    error: 'Claim not found or access denied',
  };
  for (const claimId of ['case-mk', 'case-ks', 'case-nowhere']) {
    await requestWithOneRow(
      admin,
      { actorId: 'other-mk', operation: 'supportHandoffs.createOwn', claimId, code: 'NOT_FOUND' },
      () => handoff(claimId),
      deniedHandoff
    );
  }

  await requestWithOneRow(
    admin,
    { actorId: 'other-mk', operation: 'claims.updateDraft', claimId: 'case-mk', code: 'NOT_FOUND' },
    () =>
      updateDraftClaim('case-mk', {
        title: 'Synthetic case',
        category: 'property',
        companyName: 'Synthetic insurer',
        description: 'Synthetic draft description',
        currency: 'EUR',
        files: [],
      }),
    { success: false, error: 'Access denied' }
  );

  const before = await auditRows(admin, 'action.refused');
  await admin.unsafe(`revoke insert on audit_log from ${runtimeRole}`);
  try {
    await expect(handoff('case-ks')).resolves.toEqual(deniedHandoff);
    expect(await auditRows(admin, 'action.refused')).toEqual(before);
  } finally {
    await admin.unsafe(`grant insert on audit_log to ${runtimeRole}`);
  }

  auth.mockRejectedValueOnce(new MissingTenantError('Synthetic missing tenant'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    await expect(unassignOwnerAction('case-mk', 'en')).resolves.toEqual({
      success: false,
      error: 'Assignment failed. Please try again.',
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith('[SafeAction] refused', {
      operation: 'adminClaims.unassignOwner',
      basis: 'role',
      code: 'MISSING_TENANT',
      subjectType: 'claim',
    });
    expect(await auditRows(admin, 'action.refused')).toEqual(before);
  } finally {
    warn.mockRestore();
  }
}
