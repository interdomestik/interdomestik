import type { ProtectedActionContext } from '@/lib/safe-action';
import { isClaimUploadPaused } from './claim-upload-cutover';
import { requestClaimUploadSignature } from './claim-upload-signature';
export {
  validateConfirmedClaimUpload,
  type ClaimUploadConfirmationInput,
} from './confirmed-claim-upload-validation';
export { hasPersistedClaimDocument } from './claim-document-replay';
import { validateApprovedUpload } from './refuse-unapproved-upload';
import { isOpaqueUploadLogId } from '@/lib/storage/upload-log-id';
export { validateStoredObject } from './stored-object-validation';
import { LOCALES } from '@/i18n/locales';
import { safeErrorClass } from '@interdomestik/domain-communications/server-error';
import { randomUUID } from 'crypto';
import { revalidatePath } from 'next/cache';

import { assertEvidenceStoragePath, buildEvidenceStoragePath } from './storage-path';
import { createClaimUploadIntentToken } from './claim-upload-intent';
export { createClaimUploadIntentToken } from './claim-upload-intent';
export {
  InformationRequestUploadConflictError,
  persistClaimDocumentAndQueueWorkflows,
  type UploadCategory,
} from './claim-document-persistence';

export type SharedGenerateUploadUrlResult =
  | {
      success: true;
      url: string;
      path: string;
      id: string;
      token: string;
      bucket: string;
      deterministicE2E?: true;
      intentToken: string;
    }
  | { success: false; error: string; status: 400 | 403 | 413 | 500 };

export function revalidatePathForAllLocales(path: string): void {
  for (const locale of LOCALES) {
    revalidatePath(`/${locale}${path}`);
  }
}

export function sanitizeClaimUploadExtension(fileName: string): string {
  const ext =
    fileName
      .split('.')
      .pop()
      ?.toLowerCase()
      .replaceAll(/[^a-z0-9]/g, '') || 'bin';
  return ext.slice(0, 16) || 'bin';
}

export async function createSignedUploadUrl(params: {
  actorId: string;
  authority: ProtectedActionContext['authority'];
  bucket: string;
  claimId: string;
  fileName: string;
  fileSize: number;
  informationRequestId?: string;
  logPrefix: string;
  mimeType: string;
  readClaimId?: string;
  selfSupply?: true;
  storageContentType?: string;
  tenantId: string;
}): Promise<SharedGenerateUploadUrlResult> {
  const {
    actorId,
    authority,
    bucket,
    claimId,
    fileName,
    fileSize,
    informationRequestId,
    logPrefix,
    mimeType,
    storageContentType,
    tenantId,
  } = params;

  if (
    await isClaimUploadPaused(
      authority,
      tenantId,
      claimId,
      params.selfSupply ? 'self-supply' : 'staff'
    )
  ) {
    return { success: false, error: 'Forbidden', status: 403 };
  }
  const validation = validateApprovedUpload({ fileName, fileSize, mimeType, storageContentType });
  if (!validation.success) return validation;

  const fileId = randomUUID();
  let path: string;

  try {
    path = buildEvidenceStoragePath({
      bucket,
      claimId,
      fileId,
      fileName,
      shape: 'assigned',
      tenantId,
    });
    assertEvidenceStoragePath({
      bucket,
      claimId,
      fileId,
      shape: 'assigned',
      storagePath: path,
      tenantId,
    });
  } catch {
    return { success: false, error: 'Invalid file name', status: 400 };
  }

  const diagnostic = {
    bucket,
    evidenceId: fileId,
    fileSize,
    fileType: validation.mimeType,
    ...(isOpaqueUploadLogId(params.readClaimId) ? { claimId: params.readClaimId } : {}),
  };
  try {
    const data = await requestClaimUploadSignature({ diagnostic, path, tenantId, logPrefix });
    if (!data) return { success: false, error: 'evidence_upload_failed', status: 500 };
    return {
      success: true,
      url: data.signedUrl,
      path,
      id: fileId,
      token: data.token,
      bucket,
      deterministicE2E: data.deterministicE2E,
      intentToken: createClaimUploadIntentToken({
        actorId,
        bucket,
        claimId,
        fileId,
        fileSize,
        informationRequestId,
        mimeType,
        storageContentType,
        storagePath: path,
        tenantId,
      }),
    };
  } catch (error) {
    console.error(`${logPrefix} generate upload URL error`, {
      ...diagnostic,
      error: safeErrorClass(error),
    });
    return { success: false, error: 'evidence_upload_failed', status: 500 };
  }
}
