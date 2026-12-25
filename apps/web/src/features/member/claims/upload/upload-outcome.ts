import {
  SignedUploadRetryError,
  type PendingSignedUpload,
} from '@/features/claims/components/use-signed-upload-retry';
import { isTerminalEvidenceError } from '@/features/claims/upload/evidence-upload-error';

/** What is known after an attempt that did not end in a confirmation of the server. */
export type UploadFailure =
  /** The office has nothing; the same attempt may be repeated. */
  | { kind: 'notSent' }
  /** The confirmation was asked for and its answer is missing: it may have been saved. */
  | { kind: 'unknown' }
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
    if (error.status === 401) return { kind: 'signedOut' };
    if (error.status !== undefined && error.status >= 400 && error.status < 500) {
      return { kind: 'refused' };
    }
  }
  return { kind: stage === 'confirm' ? 'unknown' : 'notSent' };
}
