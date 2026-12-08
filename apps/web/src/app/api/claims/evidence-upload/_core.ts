import { isClaimUploadPaused } from '@/features/claims/upload/server/claim-upload-cutover';
import { isInboundPilotCase } from '@interdomestik/domain-claims/claims/inbound-upload';
import {
  resolveStorageUploadContentType,
  resolveUploadMimeType,
} from '@/features/admin/claims/components/ops/file-upload-meta';

import {
  assertEvidenceStoragePath,
  buildEvidenceStoragePath,
} from '@/features/claims/upload/server/storage-path';
import {
  findAccessibleAdminUploadClaim,
  findOwnedMemberInformationRequest,
  findOwnedMemberUploadClaim,
} from '@/features/claims/upload/server/access';
import { resolveEvidenceBucketName } from '@/lib/storage/evidence-bucket';

import { withMemberAcceptance } from '@/lib/privacy/require-member-acceptance';
import { guardSessionWrite } from '@/lib/safe-route.origins';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import * as Sentry from '@sentry/nextjs';
import { randomUUID } from 'node:crypto';

import { confirmEvidenceUpload } from './confirm';
import { isAdminUploadRole } from './admin-upload-role';
import { parseEvidenceUploadForm, type UploadCategory } from './parse-evidence-upload-form';
import { jsonError, createUploadIntent, uploadEvidenceObject } from './_upload';

export type ResponseResult<T> = { success: true; data: T } | { success: false; response: Response };
type ClaimAccess =
  { success: true; isAdminSurface: boolean } | { success: false; status: 401 | 404 };

async function validateClaimAccess(params: {
  branchId?: string | null;
  claimId: string;
  role: string | null | undefined;
  authority: TenantAuthority;
  userId: string;
}): Promise<ClaimAccess> {
  const { claimId, role, authority, userId } = params;
  const isAdminSurface = isAdminUploadRole(role);

  if (isAdminSurface) {
    const claim = await findAccessibleAdminUploadClaim({
      branchId: params.branchId ?? null,
      claimId,
      role,
      authority,
      userId,
    });

    return claim ? { success: true, isAdminSurface } : { success: false, status: 404 };
  }

  const claim = await findOwnedMemberUploadClaim({ claimId, authority, role, userId });

  if (!claim) {
    return { success: false, status: 404 };
  }

  return { success: true, isAdminSurface };
}

function resolveEvidenceBucket(): ResponseResult<string> {
  try {
    return { success: true, data: resolveEvidenceBucketName() };
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Invalid storage configuration for tenant evidence bucket';
    return { success: false, response: jsonError(message, 500) };
  }
}

function captureConfirmFailure(params: {
  bucket: string;
  category: UploadCategory;
  claimId: string;
  confirmError: string;
  confirmStatus: number;
  fileId: string;
  role: string | null;
  storagePath: string;
  tenantId: string;
  userId: string;
}) {
  Sentry.captureMessage('claim.evidence_upload.confirm_failed_after_storage_upload', {
    level: 'warning',
    extra: params,
  });
}

// WP-12.1 cutover: a paused case refuses its channel; staff never self-upload to a pilot case.
async function isEvidenceUploadClosed(
  authority: AuthorizedSession['authority'],
  tenantId: string,
  claimId: string,
  isAdminSurface: boolean
) {
  if (
    await isClaimUploadPaused(
      authority,
      tenantId,
      claimId,
      isAdminSurface ? 'staff' : 'self-supply'
    )
  )
    return true;
  return isAdminSurface && (await isInboundPilotCase(authority, claimId));
}

async function uploadEvidence(authorized: AuthorizedSession, request: Request) {
  const { session, authority } = authorized;
  const { principal, tenantId } = readTenantAuthority(authority);
  if (principal?.role === 'agent') return jsonError('Forbidden', 403);
  const form = await parseEvidenceUploadForm(request);
  if (!form.success) return form.response;

  const evidenceBucket = resolveEvidenceBucket();
  if (!evidenceBucket.success) return evidenceBucket.response;

  const { aiExtractionConsentGranted, category, claimId, file, informationRequestId, locale } =
    form.data;
  const bucket = evidenceBucket.data;
  const role = session.user.role ?? null;
  const claimAccess = await validateClaimAccess({
    branchId: session.user.branchId ?? null,
    claimId,
    role,
    authority,
    userId: session.user.id,
  });

  if (!claimAccess.success) {
    return jsonError(
      claimAccess.status === 404 ? 'Claim not found' : 'Unauthorized',
      claimAccess.status
    );
  }

  if (await isEvidenceUploadClosed(authority, tenantId, claimId, claimAccess.isAdminSurface)) {
    return jsonError('Forbidden', 403);
  }

  if (informationRequestId && claimAccess.isAdminSurface) {
    return jsonError('Information request not found', 404);
  }

  if (
    informationRequestId &&
    !(await findOwnedMemberInformationRequest({
      claimId,
      informationRequestId,
      authority,
      userId: session.user.id,
    }))
  ) {
    return jsonError('Information request not found', 404);
  }

  const resolvedMimeType = resolveUploadMimeType(file);
  const storageContentType = resolveStorageUploadContentType(file);
  const fileId = randomUUID();
  let storagePath: string;

  try {
    storagePath = buildEvidenceStoragePath({
      bucket,
      claimId,
      fileId,
      fileName: file.name,
      shape: 'assigned',
      tenantId,
    });
    assertEvidenceStoragePath({
      bucket,
      claimId,
      fileId,
      shape: 'assigned',
      storagePath,
      tenantId,
    });
  } catch {
    return jsonError('Invalid form payload', 400);
  }

  const uploadIntent = createUploadIntent({
    bucket,
    claimId,
    file,
    fileId,
    informationRequestId,
    resolvedMimeType,
    storageContentType,
    storagePath,
    tenantId,
    userId: session.user.id,
  });

  if (!uploadIntent.success) return uploadIntent.response;

  const uploadError = await uploadEvidenceObject({
    bucket,
    file,
    storageContentType,
    storagePath,
    tenantId,
  });
  if (uploadError) return uploadError;

  const confirmResult = await confirmEvidenceUpload({
    aiExtractionConsentGranted,
    bucket,
    category,
    claimId,
    file,
    fileId,
    informationRequestId,
    isAdminSurface: claimAccess.isAdminSurface,
    locale,
    resolvedMimeType,
    storageContentType,
    storagePath,
    uploadIntentToken: uploadIntent.data,
  });

  if (!confirmResult.success) {
    captureConfirmFailure({
      bucket,
      category,
      claimId,
      confirmError: confirmResult.error,
      confirmStatus: confirmResult.status,
      fileId,
      role,
      storagePath,
      tenantId,
      userId: session.user.id,
    });
    return jsonError(confirmResult.error, confirmResult.status);
  }

  return Response.json({ success: true, fileId, storagePath });
}

export const POST = withMemberAcceptance(uploadEvidence, {
  preflight: request =>
    guardSessionWrite(request, '/api/claims/evidence-upload', 'multipart/form-data'),
  authenticationRefusal: () => jsonError('Unauthorized', 401),
  onError: error => {
    Sentry.captureException(error);
    return jsonError('Service unavailable', 503);
  },
});
