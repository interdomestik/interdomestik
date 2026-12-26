import { EXPIRED_UPLOAD_ERROR } from '../evidence-upload-error';

/**
 * The signed upload id already names a document that is not this exact upload (different metadata,
 * uploader, claim, or tenant). The message is deliberately generic so no stored row is echoed;
 * existing callers surface it through their generic metadata-failure response.
 */
export class ClaimDocumentUploadConflictError extends Error {
  constructor() {
    super('Document upload conflicts with an existing document.');
    this.name = 'ClaimDocumentUploadConflictError';
  }
}

/** The id of this upload is closed: nothing is stored under it and nothing will be. */
export class ClaimUploadExpiredError extends Error {
  constructor() {
    super(EXPIRED_UPLOAD_ERROR);
    this.name = 'ClaimUploadExpiredError';
  }
}

/** What both upload actions answer when the locked decision was a refusal; null for a failure. */
export function claimUploadRefusal(error: unknown) {
  if (error instanceof ClaimUploadExpiredError) {
    return { success: false, error: error.message, status: 409 } as const;
  }
  if (error instanceof ClaimDocumentUploadConflictError) {
    return {
      success: false,
      error: 'Upload changed. Reload the case and check its documents.',
      status: 409,
    } as const;
  }
  return null;
}
