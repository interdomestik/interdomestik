import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { isTenantAuthority, readTenantAuthority } from '@interdomestik/database/tenant-authority';
import { getUploadActionMocks } from './actions-mocks.spec';
import { confirmUpload, generateUploadUrl } from './actions';
import { describe, expect, it, vi } from 'vitest';
import { createConfirmUploadParams } from './actions.test-fixtures';

const hoisted = getUploadActionMocks();

const ROLE_CASES = [
  ['member', 'member'],
  ['user', 'member'],
] as const;
// Other roles reach no member upload claim: findOwnedMemberUploadClaim gates member actors.

describe('member upload trusted canonical actor', () => {
  it('refuses before protected work when acceptance is missing', async () => {
    refuseAcceptance();
    await expect(
      generateUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
    ).resolves.toEqual({ success: false, error: 'acceptance_required', status: 403 });
    refuseAcceptance();
    await expect(confirmUpload(createConfirmUploadParams())).resolves.toEqual({
      success: false,
      error: 'acceptance_required',
      status: 403,
    });
    expect(hoisted.findOwnedMemberUploadClaim).not.toHaveBeenCalled();
    expect(hoisted.insert).not.toHaveBeenCalled();
  });

  it.each(ROLE_CASES)(
    'preserves the %s actor as %s through lookup and metadata',
    async (role, _actorRole) => {
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'member-1', tenantId: 'tenant-1', role },
      });
      expect(
        (await generateUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)).success
      ).toBe(true);
      // The lookup runs under the session tenant authority, which carries the session role.
      expect(hoisted.findOwnedMemberUploadClaim).toHaveBeenLastCalledWith({
        claimId: 'claim-1',
        authority: expect.any(Object),
        role,
        userId: 'member-1',
      });
      await expect(confirmUpload(createConfirmUploadParams())).resolves.toEqual({ success: true });
      // The write runs under the session authority, whose principal carries the session role.
      const context = hoisted.withTenantContext.mock.calls.at(-1)![0];
      expect(isTenantAuthority(context)).toBe(true);
      expect(readTenantAuthority(context).tenantId).toBe('tenant-1');
    }
  );

  it('refuses a former member who is now an agent before upload lookup or confirmation', async () => {
    hoisted.authGetSession.mockResolvedValue({
      user: { id: 'member-1', tenantId: 'tenant-1', role: 'agent' },
    });
    const refused = { success: false, error: 'Forbidden', status: 403 };

    await expect(
      generateUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
    ).resolves.toEqual(refused);
    await expect(confirmUpload(createConfirmUploadParams())).resolves.toEqual(refused);
    expect(hoisted.findOwnedMemberUploadClaim).not.toHaveBeenCalled();
    expect(hoisted.createSignedUploadUrl).not.toHaveBeenCalled();
    expect(hoisted.listStorageObjects).not.toHaveBeenCalled();
    expect(hoisted.insert).not.toHaveBeenCalled();
  });

  it.each([null, undefined])(
    'denies a missing actor role %s before lookup or write',
    async role => {
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'member-1', tenantId: 'tenant-1', role },
      });
      await expect(
        generateUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
      ).resolves.toEqual({ success: false, error: 'FORBIDDEN', status: 403 });
      await expect(confirmUpload(createConfirmUploadParams())).resolves.toEqual({
        success: false,
        error: 'FORBIDDEN',
        status: 403,
      });
      expect(hoisted.findOwnedMemberUploadClaim).not.toHaveBeenCalled();
      expect(hoisted.withTenantContext).not.toHaveBeenCalled();
      expect(hoisted.insert).not.toHaveBeenCalled();
    }
  );
  it.each(['auditor', 'global_support'])(
    'refuses a %s owner through the real guard',
    async role => {
      const access = await vi.importActual<typeof import('@/features/claims/upload/server/access')>(
        '@/features/claims/upload/server/access'
      );
      hoisted.findOwnedMemberUploadClaim.mockImplementationOnce(access.findOwnedMemberUploadClaim);
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'member-1', tenantId: 'tenant-1', role },
      });

      const result = await generateUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024);
      expect(result.success).toBe(false);
      expect(hoisted.withTenantContext).not.toHaveBeenCalled();
    }
  );

  it('returns a safe conflict when ownership changed after lookup but before metadata persistence', async () => {
    hoisted.metadataClaimRows.mockResolvedValueOnce([]);
    await expect(confirmUpload(createConfirmUploadParams())).resolves.toEqual({
      success: false,
      status: 409,
      error: 'Upload changed. Reload the case and check its documents.',
    });
    expect(hoisted.findOwnedMemberUploadClaim).toHaveBeenCalledTimes(1);
    expect(hoisted.insert).not.toHaveBeenCalled();
    expect(hoisted.queueClaimDocumentAiWorkflows).not.toHaveBeenCalled();
    expect(hoisted.revalidatePath).not.toHaveBeenCalled();
  });
});
