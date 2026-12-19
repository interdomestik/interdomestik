import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  enrolled: vi.fn(),
  captureException: vi.fn(),
  authGetSession: vi.fn(),
  headers: vi.fn(),
  resolveEvidenceBucketName: vi.fn(),
  findAccessibleAdminUploadClaim: vi.fn(),
  revalidatePath: vi.fn(),
  createSignedUploadUrl: vi.fn(),
  persistClaimDocumentAndQueueWorkflows: vi.fn(),
  validateConfirmedClaimUpload: vi.fn(),
}));

vi.mock('@sentry/nextjs', () => ({ captureException: hoisted.captureException }));

vi.mock('@interdomestik/domain-claims/claims/inbound-upload', () => ({
  isInboundPilotCase: hoisted.enrolled,
  readClaimUploadPaused: () => Promise.resolve(false),
}));
vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: () =>
    hoisted
      .authGetSession()
      .then((session: { user: { tenantId: string } } | null) =>
        session ? { session, authority: mintTestTenantAuthority(session.user.tenantId) } : null
      ),
}));
vi.mock('next/headers', () => ({ headers: hoisted.headers }));
vi.mock('@/lib/storage/evidence-bucket', () => ({
  DEFAULT_EVIDENCE_BUCKET: 'claim-evidence',
  resolveEvidenceBucketName: hoisted.resolveEvidenceBucketName,
}));
vi.mock('next/cache', () => ({ revalidatePath: hoisted.revalidatePath }));
vi.mock('@/features/claims/upload/server/access', () => ({
  findAccessibleAdminUploadClaim: hoisted.findAccessibleAdminUploadClaim,
}));
vi.mock('@/features/claims/upload/server/shared-upload', () => ({
  createSignedUploadUrl: hoisted.createSignedUploadUrl,
  persistClaimDocumentAndQueueWorkflows: hoisted.persistClaimDocumentAndQueueWorkflows,
  revalidatePathForAllLocales: (path: string) => hoisted.revalidatePath(`/mk${path}`),
  validateConfirmedClaimUpload: hoisted.validateConfirmedClaimUpload,
}));

import { ClaimDocumentUploadConflictError } from '@/features/claims/upload/server/claim-document-upload-conflict';
import { confirmAdminUpload, generateAdminUploadUrl } from './evidence-upload';

describe('admin claim evidence upload actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enrolled.mockReset().mockResolvedValue(false);
    hoisted.headers.mockResolvedValue(
      new Headers([
        ['host', 'mk.127.0.0.1.nip.io:3000'],
        ['x-forwarded-host', 'mk.127.0.0.1.nip.io:3000'],
      ])
    );
    hoisted.authGetSession.mockResolvedValue({
      user: { id: 'admin-1', tenantId: 'tenant-1', role: 'admin' },
    });
    hoisted.resolveEvidenceBucketName.mockReturnValue('claim-evidence');
    hoisted.findAccessibleAdminUploadClaim.mockResolvedValue({
      branchId: 'branch-1',
      staffId: 'staff-1',
    });
    hoisted.createSignedUploadUrl.mockResolvedValue({
      success: true,
      bucket: 'claim-evidence',
      path: 'pii/tenants/tenant-1/claims/claim-1/file.pdf',
      token: 'upload-token',
      intentToken: 'upload-intent-token',
      id: 'file-id',
    });
    hoisted.persistClaimDocumentAndQueueWorkflows.mockResolvedValue(undefined);
    hoisted.validateConfirmedClaimUpload.mockResolvedValue({ success: true });
  });

  it.each(['admin', 'super_admin', 'tenant_admin', 'staff'])(
    'preserves canonical %s role admission before claim scoping',
    async role => {
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'actor-1', tenantId: 'tenant-1', role },
      });
      expect(
        (await generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 128)).success
      ).toBe(true);
      expect(hoisted.findAccessibleAdminUploadClaim).toHaveBeenCalledOnce();
      expect(hoisted.findAccessibleAdminUploadClaim).toHaveBeenCalledWith(
        expect.objectContaining({ authority: expect.any(Object), role })
      );
    }
  );

  it('returns a typed failure without signing when the enrollment read fails', async () => {
    hoisted.authGetSession.mockResolvedValue({
      user: { id: 'staff-1', tenantId: 'tenant-1', role: 'staff' },
    });
    hoisted.enrolled.mockRejectedValueOnce({ code: '57014' });
    await expect(
      generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 128)
    ).resolves.toEqual({
      success: false,
      error: 'evidence_upload_failed',
      status: 500,
    });
    expect(hoisted.captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: expect.stringContaining('57014') })
    );
    expect(hoisted.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it.each(['member', 'user', 'agent', 'unknown', null, undefined])(
    'rejects excluded role %s before claim access',
    async role => {
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'actor-1', tenantId: 'tenant-1', role },
      });
      expect(
        await generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 128)
      ).toEqual({ success: false, error: 'Unauthorized', status: 401 });
      expect(hoisted.findAccessibleAdminUploadClaim).not.toHaveBeenCalled();
    }
  );

  it('accepts IDA with no tenant-bearing host and one session read', async () => {
    hoisted.headers.mockResolvedValue(new Headers({ host: 'interdomestik.localhost:3000' }));
    expect(
      (await generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)).success
    ).toBe(true);
    expect(hoisted.authGetSession).toHaveBeenCalledOnce();
  });

  it('rejects upload URL issuance for non-admin roles on the admin flow', async () => {
    hoisted.authGetSession.mockResolvedValueOnce({
      user: { id: 'member-1', tenantId: 'tenant-1', role: 'member' },
    });

    await expect(
      generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
    ).resolves.toEqual({ success: false, error: 'Unauthorized', status: 401 });
  });

  it('denies upload URL issuance for staff outside claim scope', async () => {
    hoisted.authGetSession.mockResolvedValueOnce({
      user: { id: 'staff-2', tenantId: 'tenant-1', role: 'staff', branchId: 'branch-2' },
    });
    hoisted.findAccessibleAdminUploadClaim.mockResolvedValueOnce(null);

    await expect(
      generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
    ).resolves.toEqual({ success: false, error: 'Claim not found', status: 404 });

    expect(hoisted.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('allows assigned staff even when the claim branch differs', async () => {
    hoisted.authGetSession.mockResolvedValueOnce({
      user: { id: 'staff-2', tenantId: 'tenant-1', role: 'staff', branchId: 'branch-2' },
    });
    hoisted.findAccessibleAdminUploadClaim.mockResolvedValueOnce({
      branchId: 'branch-1',
      staffId: 'staff-2',
    });

    await expect(
      generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
    ).resolves.toEqual(
      expect.objectContaining({
        success: true,
        id: 'file-id',
      })
    );
  });

  it.each(['branch-1', 'branch-2'])(
    'denies manager issue and confirm in %s before claim access',
    async branchId => {
      hoisted.authGetSession.mockResolvedValue({
        user: {
          id: 'branch-manager-1',
          tenantId: 'tenant-1',
          role: 'branch_manager',
          branchId,
        },
      });
      await expect(
        generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 1024)
      ).resolves.toEqual({ success: false, error: 'Unauthorized', status: 401 });

      await expect(
        confirmAdminUpload({
          claimId: 'claim-1',
          storagePath: 'pii/tenants/tenant-1/claims/claim-1/file.pdf',
          originalName: 'evidence.pdf',
          mimeType: 'application/pdf',
          fileSize: 1024,
          fileId: 'file-id',
          uploadIntentToken: 'upload-intent-token',
          uploadedBucket: 'claim-evidence',
        })
      ).resolves.toEqual({ success: false, error: 'Unauthorized', status: 401 });

      expect(hoisted.findAccessibleAdminUploadClaim).not.toHaveBeenCalled();
      expect(hoisted.createSignedUploadUrl).not.toHaveBeenCalled();
      expect(hoisted.validateConfirmedClaimUpload).not.toHaveBeenCalled();
      expect(hoisted.persistClaimDocumentAndQueueWorkflows).not.toHaveBeenCalled();
    }
  );

  it.each(['staff', 'admin', 'tenant_admin', 'super_admin'])(
    'preserves %s confirmation and revalidation',
    async role => {
      hoisted.authGetSession.mockResolvedValue({
        user: { id: 'actor-1', tenantId: 'tenant-1', role },
      });
      await expect(
        confirmAdminUpload({
          claimId: 'claim-1',
          storagePath: 'pii/tenants/tenant-1/claims/claim-1/file.pdf',
          originalName: 'evidence.pdf',
          mimeType: 'application/pdf',
          fileSize: 1024,
          fileId: 'file-id',
          uploadIntentToken: 'upload-intent-token',
          uploadedBucket: 'claim-evidence',
        })
      ).resolves.toEqual({ success: true });

      expect(hoisted.revalidatePath).toHaveBeenCalledWith('/mk/admin/claims/claim-1');
      expect(hoisted.persistClaimDocumentAndQueueWorkflows).toHaveBeenCalledWith(
        expect.not.objectContaining({ aiExtractionConsent: expect.anything() })
      );
      expect(hoisted.persistClaimDocumentAndQueueWorkflows).toHaveBeenCalledWith(
        expect.objectContaining({
          authority: expect.any(Object),
          tenantId: 'tenant-1',
          actorRole: role,
        })
      );
    }
  );
  it('returns a safe conflict without revalidation when persisted metadata differs', async () => {
    hoisted.persistClaimDocumentAndQueueWorkflows.mockRejectedValueOnce(
      new ClaimDocumentUploadConflictError()
    );
    await expect(
      confirmAdminUpload({
        claimId: 'claim-1',
        storagePath: 'pii/tenants/tenant-1/claims/claim-1/file.pdf',
        originalName: 'evidence.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        fileId: 'file-id',
        uploadIntentToken: 'upload-intent-token',
        uploadedBucket: 'claim-evidence',
      })
    ).resolves.toEqual({
      success: false,
      error: 'Upload changed. Reload the case and check its documents.',
      status: 409,
    });
    expect(hoisted.revalidatePath).not.toHaveBeenCalled();
  });

  it('rejects forged upload metadata before persistence', async () => {
    hoisted.validateConfirmedClaimUpload.mockResolvedValueOnce({
      success: false,
      error: 'Uploaded file metadata mismatch. Please retry upload.',
      status: 409,
    });

    await expect(
      confirmAdminUpload({
        claimId: 'claim-1',
        storagePath: 'pii/tenants/tenant-1/claims/claim-1/file.pdf',
        originalName: 'evidence.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        fileId: 'file-id',
        uploadIntentToken: 'upload-intent-token',
        uploadedBucket: 'claim-evidence',
      })
    ).resolves.toEqual({
      success: false,
      error: 'Uploaded file metadata mismatch. Please retry upload.',
      status: 409,
    });

    expect(hoisted.persistClaimDocumentAndQueueWorkflows).not.toHaveBeenCalled();
  });
  it('refuses a legacy issuer for an enrolled case before signing', async () => {
    hoisted.enrolled.mockResolvedValueOnce(true);
    await expect(
      generateAdminUploadUrl('claim-1', 'evidence.pdf', 'application/pdf', 100)
    ).resolves.toMatchObject({ success: false, status: 403 });
    expect(hoisted.createSignedUploadUrl).not.toHaveBeenCalled();
  });
});
