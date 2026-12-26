import type { TenantTransaction } from '@interdomestik/database';
import { withPrincipalTenantContext } from '@interdomestik/database/free-start-drafts';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import {
  linkInformationRequestEvidence,
  lockClaimForEvidence,
  matchesInformationRequestEvidence,
} from '@interdomestik/domain-claims/claims/evidence-confirmation';
import {
  confirmClaimEvidence,
  type EvidenceUploadConsent,
  type VerifiedEvidenceUpload,
} from '@interdomestik/domain-documents/claim-evidence';
import {
  ClaimDocumentUploadConflictError,
  ClaimUploadClosingError,
  ClaimUploadExpiredError,
} from './claim-document-upload-conflict';
import { isMemberUploadRole } from './member-upload-role';

export { ClaimDocumentUploadConflictError } from './claim-document-upload-conflict';

export type UploadCategory = VerifiedEvidenceUpload['category'];

export type PersistClaimDocumentParams = Omit<VerifiedEvidenceUpload, 'bucket'> & {
  actorRole?: string;
  aiExtractionConsent?: EvidenceUploadConsent;
  authority: TenantAuthority;
  expectedClaimOwnerId?: string;
  claimId: string;
  logPrefix: string;
  resolvedBucket: string;
  tenantId: string;
  userId: string;
  informationRequestId?: string;
  /** The end of the signed permission for this id; after it nothing new is stored under the id. */
  uploadExpiresAt?: number;
};

type ClaimDocumentOutcome = 'created' | 'replayed' | 'closing' | 'expired' | 'open';

export class InformationRequestUploadConflictError extends Error {
  constructor() {
    super('Information request changed. Refresh the case and retry.');
    this.name = 'InformationRequestUploadConflictError';
  }
}

export class ClaimDocumentActorRoleError extends Error {
  constructor() {
    super('A trusted upload actor role is required to persist claim document metadata.');
    this.name = 'ClaimDocumentActorRoleError';
  }
}

export class ClaimDocumentTenantAuthorityError extends Error {
  constructor() {
    super('The claim document write does not belong to the tenant of the supplied authority.');
    this.name = 'ClaimDocumentTenantAuthorityError';
  }
}

/**
 * Every answer about an upload is given here, under the lock of its claim: a late confirmation and
 * a retry after the expiry come one after the other, and the second sees what the first has done.
 */
async function decideClaimDocument(
  tx: TenantTransaction,
  params: PersistClaimDocumentParams,
  replayOnly: boolean
): Promise<ClaimDocumentOutcome> {
  const { authority, claimId, fileId, informationRequestId } = params;
  const memberSurface = isMemberUploadRole(readTenantAuthority(authority).principal?.role);
  const verifiedScope = await lockClaimForEvidence(tx, {
    authority,
    claimId,
    surface: memberSurface ? 'member' : 'admin',
    informationRequestId,
    replayOnly,
  });
  if (!verifiedScope) {
    throw informationRequestId === undefined
      ? new ClaimDocumentUploadConflictError()
      : new InformationRequestUploadConflictError();
  }

  const outcome = await confirmClaimEvidence(tx, {
    verifiedScope,
    verifiedUpload: {
      fileId,
      originalName: params.originalName,
      storagePath: params.storagePath,
      mimeType: params.mimeType,
      fileSize: params.fileSize,
      bucket: params.resolvedBucket,
      category: params.category,
    },
    consent: memberSurface ? params.aiExtractionConsent : undefined,
    expiresAt: params.uploadExpiresAt,
    replayOnly,
  });

  if (outcome === 'created') {
    await linkInformationRequestEvidence(tx, verifiedScope, fileId);
  }
  if (
    outcome === 'conflict' ||
    (outcome === 'replayed' &&
      !(await matchesInformationRequestEvidence(tx, verifiedScope, fileId)))
  ) {
    throw new ClaimDocumentUploadConflictError();
  }
  return outcome;
}

async function writeClaimDocument(
  params: PersistClaimDocumentParams,
  replayOnly: boolean
): Promise<ClaimDocumentOutcome> {
  const { authority, informationRequestId } = params;
  const { tenantId, principal } = readTenantAuthority(authority);
  if (tenantId !== params.tenantId) throw new ClaimDocumentTenantAuthorityError();
  const role = principal?.role;
  const memberSurface = isMemberUploadRole(role);
  const expectedRole = memberSurface ? 'member' : role;
  if (
    !principal ||
    !role ||
    role === 'agent' ||
    principal.userId !== params.userId ||
    (informationRequestId === undefined
      ? params.actorRole !== expectedRole
      : !memberSurface || (params.actorRole !== undefined && params.actorRole !== 'member'))
  ) {
    throw new ClaimDocumentActorRoleError();
  }
  if (
    params.expectedClaimOwnerId !== undefined &&
    (!memberSurface || params.expectedClaimOwnerId !== principal.userId)
  ) {
    throw new ClaimDocumentUploadConflictError();
  }

  const decide = (tx: TenantTransaction) => decideClaimDocument(tx, params, replayOnly);
  return memberSurface && !replayOnly
    ? withPrincipalTenantContext(authority, decide)
    : withTenantAuthority(authority, decide);
}

/** Stores the document, or finds it stored already (false). After its time an id is refused. */
export async function persistClaimDocumentMetadata(
  params: PersistClaimDocumentParams
): Promise<boolean> {
  const outcome = await writeClaimDocument(params, false);
  if (outcome === 'closing') throw new ClaimUploadClosingError();
  if (outcome === 'expired') throw new ClaimUploadExpiredError();
  return outcome === 'created';
}

/** What has become of this upload; stores nothing. */
export function settleClaimDocument(
  params: PersistClaimDocumentParams
): Promise<ClaimDocumentOutcome> {
  return writeClaimDocument(params, true);
}
