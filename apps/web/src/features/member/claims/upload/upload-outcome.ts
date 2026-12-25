import {
  SignedUploadRetryError,
  type PendingSignedUpload,
} from '@/features/claims/components/use-signed-upload-retry';
import {
  EXPIRED_UPLOAD_ERROR,
  isTerminalEvidenceError,
} from '@/features/claims/upload/evidence-upload-error';

/** What is known after an attempt that did not end in a confirmation of the server. */
export type UploadFailure =
  /** The office has nothing; `answered` when the server itself has looked and said so. */
  | { kind: 'notSent'; answered?: true }
  /** The confirmation was asked for and its answer is missing: it may have been saved. */
  | { kind: 'unknown'; signedOut?: true }
  /** The server looked at the file and refused it; another file is needed. */
  | { kind: 'badFile'; error: Error }
  | { kind: 'signedOut' }
  /** The server answered no: the case, the request or the upload is not open to this member. */
  | { kind: 'refused' };

/**
 * Tells a refusal from a lost answer. Only the stage kept by the upload decides whether something
 * may already be saved: before the confirmation the office can have nothing.
 */
export function classifyUploadFailure(
  error: unknown,
  stage: PendingSignedUpload['stage'] | undefined
): UploadFailure {
  if (error instanceof SignedUploadRetryError) {
    if (isTerminalEvidenceError(error.message)) return { kind: 'badFile', error };
    if (error.message === EXPIRED_UPLOAD_ERROR) return { kind: 'notSent', answered: true };
    if (error.status === 401) return { kind: 'signedOut' };
    if (error.status !== undefined && error.status >= 400 && error.status < 500) {
      return { kind: 'refused' };
    }
  }
  return { kind: stage === 'confirm' ? 'unknown' : 'notSent' };
}

/**
 * Joins what this attempt says with what was open before it: a document that may already be with
 * the office is never reported as "not sent" because a later attempt found no session.
 */
export function settleUploadFailure(
  failure: UploadFailure,
  { mayBeSaved, sessionEnded }: Readonly<{ mayBeSaved: boolean; sessionEnded: boolean }>
): UploadFailure {
  const signedOut = failure.kind === 'signedOut' || sessionEnded;
  if (failure.kind === 'unknown' || (mayBeSaved && failure.kind === 'signedOut')) {
    return signedOut ? { kind: 'unknown', signedOut } : failure;
  }
  return failure.kind === 'notSent' && signedOut ? { kind: 'signedOut' } : failure;
}
