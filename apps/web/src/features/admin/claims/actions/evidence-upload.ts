'use server';

import { isClaimUploadPaused } from '@/features/claims/upload/server/claim-upload-cutover';
import { isInboundPilotCase } from '@interdomestik/domain-claims/claims/inbound-upload';
import { parameterFreeFailure } from '@/actions/staff-claims/register-failure';
import * as Sentry from '@sentry/nextjs';

import {
  ClaimDocumentUploadConflictError,
  ClaimUploadExpiredError,
} from '@/features/claims/upload/server/claim-document-upload-conflict';
import { deniesClaimDocumentContent } from '@/app/api/documents/branch-manager-document-boundary';

import { findAccessibleAdminUploadClaim } from '@/features/claims/upload/server/access';
import {
  createSignedUploadUrl,
  persistClaimDocumentAndQueueWorkflows,
  revalidatePathForAllLocales,
  validateConfirmedClaimUpload,
} from '@/features/claims/upload/server/shared-upload';
import { authorizeSessionTenant, type AuthorizedSession } from '@/lib/tenant-authority.server';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { resolveEvidenceBucketName } from '@/lib/storage/evidence-bucket';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { headers } from 'next/headers';
type AdminUploadRole = 'admin' | 'super_admin' | 'tenant_admin' | 'staff';

function isAdminUploadRole(role: string | null | undefined): role is AdminUploadRole {
  return !deniesClaimDocumentContent(role) && isStaffOrHigher(role);
}

type UploadContext =
  | {
      success: true;
      session: AuthorizedSession['session'];
      authority: TenantAuthority;
      tenantId: string;
      resolvedBucket: string;
    }
  | { success: false; error: string; status: 401 | 500 };

export type GenerateAdminUploadUrlResult =
  | {
      success: true;
      url: string;
      path: string;
      id: string;
      token: string;
      bucket: string;
      intentToken: string;
    }
  | { success: false; error: string; status: 400 | 401 | 403 | 404 | 413 | 500 };

export type ConfirmAdminUploadResult =
  { success: true } | { success: false; error: string; status: 401 | 403 | 404 | 409 | 500 };

export type ConfirmAdminUploadParams = {
  claimId: string;
  storagePath: string;
  originalName: string;
  mimeType: string;
  fileSize: number;
  fileId: string;
  uploadIntentToken: string;
  storageContentType?: string;
  uploadedBucket?: string;
  category?: 'evidence' | 'legal';
};

async function resolveAdminUploadContext(): Promise<UploadContext> {
  const requestHeaders = await headers();
  let authorized: AuthorizedSession | null;
  try {
    authorized = await authorizeSessionTenant(requestHeaders);
    if (!authorized || !isAdminUploadRole(authorized.session.user.role)) {
      return { success: false, error: 'Unauthorized', status: 401 };
    }
    readTenantAuthority(authorized.authority);
  } catch {
    return { success: false, error: 'Unauthorized', status: 401 };
  }
  const { session, authority } = authorized;
  const tenantId = readTenantAuthority(authority).tenantId;
  try {
    return {
      success: true,
      session,
      authority,
      tenantId,
      resolvedBucket: resolveEvidenceBucketName(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Upload bucket configuration error';
    console.error('[admin/claims] Bucket configuration error', {
      message,
      nodeEnv: process.env.NODE_ENV,
      vercelEnv: process.env.VERCEL_ENV,
    });
    return { success: false, error: message, status: 500 };
  }
}

function revalidateAdminEvidencePaths(claimId: string) {
  revalidatePathForAllLocales('/admin/claims');
  revalidatePathForAllLocales(`/admin/claims/${claimId}`);
  revalidatePathForAllLocales(`/staff/claims/${claimId}`);
  revalidatePathForAllLocales(`/member/claims/${claimId}`);
  revalidatePathForAllLocales('/member/documents');
}

export async function generateAdminUploadUrl(
  claimId: string,
  fileName: string,
  contentType: string,
  fileSize: number
): Promise<GenerateAdminUploadUrlResult> {
  const uploadContext = await resolveAdminUploadContext();
  if (!uploadContext.success) {
    return uploadContext;
  }

  const { authority, tenantId, resolvedBucket } = uploadContext;
  try {
    const claim = await findAccessibleAdminUploadClaim({
      branchId: uploadContext.session.user.branchId ?? null,
      claimId,
      role: uploadContext.session.user.role ?? null,
      authority,
      userId: uploadContext.session.user.id,
    });

    if (!claim) {
      return { success: false, error: 'Claim not found', status: 404 };
    }

    if (await isInboundPilotCase(authority, claimId)) {
      return { success: false, error: 'Forbidden', status: 403 };
    }

    return await createSignedUploadUrl({
      authority,
      actorId: uploadContext.session.user.id,
      bucket: resolvedBucket,
      claimId,
      fileName,
      fileSize,
      logPrefix: '[admin/claims]',
      mimeType: contentType,
      tenantId,
    });
  } catch (error) {
    Sentry.captureException(parameterFreeFailure(error, 'legacy staff evidence issuance'));
    return { success: false, error: 'evidence_upload_failed', status: 500 };
  }
}

export async function confirmAdminUpload(
  params: ConfirmAdminUploadParams
): Promise<ConfirmAdminUploadResult> {
  const {
    claimId,
    storagePath,
    originalName,
    mimeType,
    fileSize,
    fileId,
    uploadedBucket,
    category = 'evidence',
  } = params;
  const uploadContext = await resolveAdminUploadContext();
  if (!uploadContext.success) {
    return uploadContext;
  }

  const { session, authority, tenantId, resolvedBucket } = uploadContext;
  // The verified session role is the trusted metadata transaction role; never form input.
  const actorRole = session.user.role;
  if (!isAdminUploadRole(actorRole)) {
    return { success: false, error: 'Unauthorized', status: 401 };
  }
  const claim = await findAccessibleAdminUploadClaim({
    branchId: session.user.branchId ?? null,
    claimId,
    role: session.user.role ?? null,
    authority,
    userId: session.user.id,
  });

  if (!claim) {
    return { success: false, error: 'Claim not found', status: 404 };
  }

  try {
    if (
      (await isClaimUploadPaused(authority, tenantId, claimId)) ||
      (await isInboundPilotCase(authority, claimId))
    ) {
      return { success: false, error: 'Forbidden', status: 403 };
    }
    if (uploadedBucket && uploadedBucket !== resolvedBucket) {
      return {
        success: false,
        error: 'Upload bucket mismatch detected. Please retry upload.',
        status: 409,
      };
    }

    const validatedUpload = await validateConfirmedClaimUpload({
      authority,
      actorId: session.user.id,
      bucket: resolvedBucket,
      confirmation: params,
      logPrefix: '[admin/claims] confirmAdminUpload',
      tenantId,
    });

    if (!validatedUpload.success) {
      return validatedUpload;
    }

    if (validatedUpload.replayed) return { success: true };

    await persistClaimDocumentAndQueueWorkflows({
      category,
      claimId,
      fileId,
      fileSize,
      logPrefix: '[admin/claims] confirmAdminUpload',
      mimeType,
      originalName,
      resolvedBucket,
      storagePath,
      uploadExpiresAt: validatedUpload.uploadExpiresAt,
      authority,
      tenantId,
      userId: session.user.id,
      actorRole,
    });

    revalidateAdminEvidencePaths(claimId);
    return { success: true };
  } catch (error) {
    if (error instanceof ClaimDocumentUploadConflictError) {
      return {
        success: false,
        error: 'Upload changed. Reload the case and check its documents.',
        status: 409,
      };
    }
    if (error instanceof ClaimUploadExpiredError) {
      return { success: false, error: error.message, status: 409 };
    }
    console.error('[admin/claims] confirmAdminUpload error', error);
    return { success: false, error: 'Failed to save document metadata', status: 500 };
  }
}
