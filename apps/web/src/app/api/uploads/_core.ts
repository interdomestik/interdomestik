import { safeErrorClass } from '@interdomestik/domain-communications/server-error';
import { isOpaqueUploadLogId } from '@/features/claims/upload/server/upload-log-id';
import { isClaimUploadPaused } from '@/features/claims/upload/server/claim-upload-cutover';
import { and, claims, eq } from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { matchesAccessTenant } from '@/lib/db/access-tenant-predicate';
import { DEFAULT_EVIDENCE_BUCKET } from '@/lib/storage/evidence-bucket';
import { isMemberUploadRole } from '@/features/claims/upload/server/member-upload-role';
import { createInitialClaimUploadIntentToken } from '@/features/claims/upload/server/initial-claim-upload';
import {
  EVIDENCE_FORMATS,
  validateEvidenceFile,
} from '@/features/claims/upload/evidence-file-policy';
import { createEvidenceUploadPath } from './evidence-upload-path';
import type { UploadErr, UploadResult } from './upload-result';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';

type SessionUser = {
  id: string;
  accessTenantId?: string | null;
  role?: string | null;
  tenantId?: string | null;
};
type Session = { user: SessionUser };
export const ALLOWED_MIME_TYPES = EVIDENCE_FORMATS.map(format => format.mimeType);
export const MAX_FILE_SIZE_BYTES = EVIDENCE_FORMATS[0].maxBytes;
export const DEFAULT_BUCKET = DEFAULT_EVIDENCE_BUCKET;
export const DEFAULT_CLASSIFICATION = 'pii' as const;

export type { UploadResult } from './upload-result';

const FORBIDDEN: UploadErr = { ok: false, status: 403, error: 'Forbidden' };

export const uploadRequestSchema = z.object({
  fileName: z.string().min(1),
  fileType: z.string(),
  fileSize: z.number().positive(),
  claimId: z.string().optional(),
});

export type UploadRequest = z.infer<typeof uploadRequestSchema>;

type InitialUploadIntentResult =
  { ok: true; intentToken: string } | { ok: false; result: UploadErr };

async function resolveUploadTenantId(args: {
  authority: TenantAuthority;
  claimId?: string;
  role?: string | null;
  tenantId: string;
  userId: string;
}): Promise<
  { ok: true; tenantId: string; readClaimId?: string } | { ok: false; result: UploadErr }
> {
  const { authority, claimId, role, tenantId, userId } = args;
  if (!claimId) {
    return isMemberUploadRole(role) ? { ok: true, tenantId } : { ok: false, result: FORBIDDEN };
  }
  const claim = await withTenantAuthority(authority, tx =>
    tx.query.claims.findFirst({
      where: and(eq(claims.id, claimId), matchesAccessTenant(claims, tenantId)),
      columns: { id: true, tenantId: true, userId: true },
    })
  );
  if (!claim) {
    return { ok: false, result: { ok: false, status: 404, error: 'Claim not found' } };
  }
  if (!isMemberUploadRole(role) || claim.userId !== userId) {
    return { ok: false, result: FORBIDDEN };
  }
  return { ok: true, tenantId: claim.tenantId, readClaimId: claim.id };
}

/** The session's own non-agent principal, or null when session and authority disagree. */
function admittedUploadPrincipal(session: Session, authority: TenantAuthority) {
  const { principal, tenantId } = readTenantAuthority(authority);
  if (
    principal?.userId !== session.user.id ||
    principal.role !== (session.user.role ?? null) ||
    principal.role === 'agent'
  ) {
    return null;
  }
  return { role: principal.role, userId: principal.userId, tenantId };
}

// Public API contract (e2e/security/upload-cross-tenant.spec.ts): legacy error texts.
function fileValidationFailure(
  error: Extract<ReturnType<typeof validateEvidenceFile>, { success: false }>['error']
): UploadResult {
  if (error === 'evidence_too_large') return { ok: false, status: 413, error: 'File too large' };
  if (error === 'evidence_unsupported')
    return { ok: false, status: 415, error: 'File type not allowed' };
  return { ok: false, status: 415, error };
}

export async function createSignedUploadCore(args: {
  session: Session;
  authority: TenantAuthority;
  input: UploadRequest;
  bucket: string;
}): Promise<UploadResult> {
  const { session, authority, input, bucket } = args;
  const admitted = admittedUploadPrincipal(session, authority);
  if (!admitted) return FORBIDDEN;
  const { role, userId, tenantId } = admitted;

  const { fileName, fileType, fileSize, claimId } = input;

  const validation = validateEvidenceFile(fileName, fileSize, fileType);
  if (!validation.success) return fileValidationFailure(validation.error);
  const mimeType = validation.format.mimeType;

  const uploadTenant = await resolveUploadTenantId({
    authority,
    claimId,
    role,
    tenantId,
    userId,
  });
  if (!uploadTenant.ok) return uploadTenant.result;
  const storageTenantId = uploadTenant.tenantId;
  if (claimId && (await isClaimUploadPaused(authority, storageTenantId, claimId, 'self-supply'))) {
    return FORBIDDEN;
  }

  const generatedEvidenceId = nanoid();
  const evidenceId = /^[A-Za-z0-9]/.test(generatedEvidenceId)
    ? generatedEvidenceId
    : `e${generatedEvidenceId}`;
  const classification = DEFAULT_CLASSIFICATION;
  const pathResult = createEvidenceUploadPath({
    actorId: userId,
    bucket,
    claimId,
    evidenceId,
    fileName,
    tenantId: storageTenantId,
  });

  if (!pathResult.ok) return pathResult.result;
  const path = pathResult.path;

  let intentToken: string | undefined;
  if (!claimId) {
    const intent = createUnassignedUploadIntentToken({
      actorId: userId,
      bucket,
      fileId: evidenceId,
      fileSize,
      fileType: mimeType,
      path,
      tenantId: storageTenantId,
    });
    if (!intent.ok) {
      return intent.result;
    }
    intentToken = intent.intentToken;
  }

  const { createTenantSignedUploadUrl } = await import('@/lib/storage/service-role');
  const { data, error } = await createTenantSignedUploadUrl({
    bucket,
    context: 'initial claim evidence upload',
    family: 'claims',
    path,
    tenantId: storageTenantId,
    upsert: false,
  });

  if (error || !data) {
    console.error('[api/uploads] Signed upload URL creation failed', {
      bucket,
      evidenceId,
      fileType: mimeType,
      fileSize,
      ...(isOpaqueUploadLogId(uploadTenant.readClaimId)
        ? { claimId: uploadTenant.readClaimId }
        : {}),
      error: safeErrorClass(error),
    });
    return { ok: false, status: 500, error: 'Failed to create signed upload URL' };
  }

  return {
    ok: true,
    status: 200,
    body: {
      upload: {
        id: evidenceId,
        path,
        token: data.token,
        signedUrl: data.signedUrl,
        bucket,
        expiresIn: 300,
        mimeType,
        storageContentType: mimeType,
        ...(intentToken ? { intentToken } : {}),
      },
      classification,
      maxFileSize: validation.format.maxBytes,
      allowedMimeTypes: ALLOWED_MIME_TYPES,
    },
  };
}

function createUnassignedUploadIntentToken(args: {
  actorId: string;
  bucket: string;
  fileId: string;
  fileSize: number;
  fileType: string;
  path: string;
  tenantId: string;
}): InitialUploadIntentResult {
  const { actorId, bucket, fileId, fileSize, fileType, path, tenantId } = args;

  try {
    return {
      ok: true,
      intentToken: createInitialClaimUploadIntentToken({
        actorId,
        bucket,
        fileId,
        fileSize,
        mimeType: fileType,
        storagePath: path,
        tenantId,
      }),
    };
  } catch (error) {
    console.error('[api/uploads] Upload intent creation failed', {
      bucket,
      evidenceId: fileId,
      fileType,
      fileSize,
      error: safeErrorClass(error),
    });

    return {
      ok: false,
      result: { ok: false, status: 500, error: 'Failed to create signed upload URL' },
    };
  }
}
