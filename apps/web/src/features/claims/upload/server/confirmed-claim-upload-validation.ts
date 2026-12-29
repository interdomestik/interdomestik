import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { validateEvidenceFile } from '../evidence-file-policy';
import { CLOSING_UPLOAD_ERROR, EXPIRED_UPLOAD_ERROR } from '../evidence-upload-error';
import { validateEvidenceContent } from './validate-evidence-content';
import { validateStoredObject } from './stored-object-validation';
import { hasPersistedClaimDocument } from './claim-document-replay';
import { ClaimDocumentUploadConflictError } from './claim-document-upload-conflict';
import { settleClaimDocument } from './claim-document-write';
import { isMemberUploadRole } from './member-upload-role';
import { buildMemberAiExtractionConsent, type ConfirmUploadParams } from './upload-consent';
import {
  expectedUploadPath,
  verifyClaimUploadIntentToken,
  type ConfirmedUploadValidationResult,
} from './claim-upload-intent';

export type ClaimUploadConfirmationInput = Pick<
  ConfirmUploadParams,
  'aiExtractionConsentGranted' | 'aiExtractionConsentLocale'
> & {
  claimId: string;
  fileId: string;
  originalName?: string;
  category?: 'evidence' | 'legal';
  fileSize: number;
  informationRequestId?: string;
  mimeType: string;
  storageContentType?: string;
  storagePath: string;
  uploadIntentToken: string;
};

type ConfirmedUploadParams = {
  authority: TenantAuthority;
  actorId: string;
  bucket: string;
  confirmation: ClaimUploadConfirmationInput;
  readClaimId?: string;
  logPrefix: string;
  tenantId: string;
};

/** The answer for an id that has a document or whose time is over; null when this is a first confirmation. */
async function answerForEarlierUpload(
  { actorId, authority, bucket, confirmation, logPrefix, tenantId }: ConfirmedUploadParams,
  { memberSurface, uploadExpiresAt }: { memberSurface: boolean; uploadExpiresAt: number }
): Promise<ConfirmedUploadValidationResult | null> {
  const { claimId, fileId } = confirmation;
  const mayBeStored = await hasPersistedClaimDocument({
    authority,
    tenantId,
    claimId,
    actorId,
    fileId,
  });
  // The time here only says when to ask. Whether the id is closed is decided under the lock.
  if (!mayBeStored && uploadExpiresAt >= Date.now()) return null;
  const outcome = await settleClaimDocument({
    authority,
    tenantId,
    claimId,
    fileId,
    fileSize: confirmation.fileSize,
    mimeType: confirmation.mimeType,
    originalName: confirmation.originalName ?? '',
    resolvedBucket: bucket,
    storagePath: confirmation.storagePath,
    category: confirmation.category ?? 'evidence',
    logPrefix,
    userId: actorId,
    actorRole: memberSurface
      ? 'member'
      : (readTenantAuthority(authority).principal?.role ?? undefined),
    informationRequestId: confirmation.informationRequestId,
    aiExtractionConsent: memberSurface ? buildMemberAiExtractionConsent(confirmation) : undefined,
    uploadExpiresAt,
  });
  if (outcome === 'replayed') return { success: true, replayed: true };
  if (outcome === 'closing') return { success: false, error: CLOSING_UPLOAD_ERROR, status: 500 };
  if (outcome === 'expired') return { success: false, error: EXPIRED_UPLOAD_ERROR, status: 409 };
  if (mayBeStored) throw new ClaimDocumentUploadConflictError();
  return null;
}

export async function validateConfirmedClaimUpload(
  params: ConfirmedUploadParams
): Promise<ConfirmedUploadValidationResult> {
  const { actorId, bucket, confirmation, logPrefix, tenantId } = params;
  const { principal, tenantId: authorityTenantId } = readTenantAuthority(params.authority);
  if (principal?.role === 'agent') {
    return { success: false, error: 'evidence_upload_forbidden', status: 409 };
  }
  const {
    claimId,
    fileId,
    fileSize,
    informationRequestId,
    mimeType,
    storageContentType,
    storagePath,
    uploadIntentToken,
  } = confirmation;

  if (!expectedUploadPath({ bucket, claimId, fileId, storagePath, tenantId })) {
    return {
      success: false,
      error: 'Uploaded file metadata mismatch. Please retry upload.',
      status: 409,
    };
  }

  const validation = validateEvidenceFile(storagePath, fileSize, mimeType);
  if (!validation.success) return { success: false, error: validation.error, status: 409 };
  const namedFormat = validateEvidenceFile(
    confirmation.originalName ?? storagePath,
    fileSize,
    mimeType
  );
  if (
    !namedFormat.success ||
    namedFormat.format.mimeType !== mimeType ||
    validation.format.mimeType !== mimeType ||
    (storageContentType ?? mimeType) !== mimeType
  ) {
    return { success: false, error: 'evidence_unsupported', status: 409 };
  }

  const intentResult = verifyClaimUploadIntentToken({
    actorId,
    bucket,
    claimId,
    fileId,
    fileSize,
    informationRequestId,
    intentToken: uploadIntentToken,
    mimeType,
    storageContentType,
    storagePath,
    tenantId,
  });

  if (!intentResult.success) {
    return intentResult;
  }

  if (principal?.userId !== actorId || authorityTenantId !== tenantId) {
    return {
      success: false,
      error: 'Upload confirmation expired. Please retry upload.',
      status: 409,
    };
  }
  const memberSurface = isMemberUploadRole(principal.role);
  if (informationRequestId !== undefined && !memberSurface) {
    return { success: false, error: 'Information request not found', status: 409 };
  }

  const uploadExpiresAt = intentResult.expiresAt;
  const earlier = await answerForEarlierUpload(params, { memberSurface, uploadExpiresAt });
  if (earlier) return earlier;

  const stored = await validateStoredObject({
    bucket,
    evidenceId: fileId,
    readClaimId: params.readClaimId,
    fileSize,
    logPrefix,
    mimeType: validation.format.mimeType,
    storagePath,
    tenantId,
  });
  if (!stored.success) return stored;
  const content = await validateEvidenceContent({
    authority: params.authority,
    bucket,
    storagePath,
    tenantId,
    format: validation.format,
  });
  return content.success ? { success: true, uploadExpiresAt } : content;
}
