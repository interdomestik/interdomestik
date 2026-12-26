import {
  SignedUploadIdentityChangedError,
  SignedUploadRetryError,
} from '@/features/claims/components/use-signed-upload-retry';
import { describe, expect, it } from 'vitest';

import { classifyUploadFailure } from './upload-outcome';

const lostConnection = new TypeError('Failed to fetch');

describe('classifyUploadFailure', () => {
  it.each([undefined, 'storage'] as const)(
    'says "not sent" when the connection breaks before the confirmation (stage %s)',
    stage => {
      expect(classifyUploadFailure(lostConnection, stage)).toEqual({ kind: 'notSent' });
      expect(
        classifyUploadFailure(new SignedUploadRetryError('Upload unavailable', 500), stage)
      ).toEqual({ kind: 'notSent' });
    }
  );

  it('says "we do not know" when the answer to the confirmation is lost or failed', () => {
    expect(classifyUploadFailure(lostConnection, 'confirm')).toEqual({ kind: 'unknown' });
    // The server may fail after it has saved the document.
    expect(
      classifyUploadFailure(new SignedUploadRetryError('Failed to save', 500), 'confirm')
    ).toEqual({ kind: 'unknown' });
  });

  it.each([400, 403, 404, 409, 413])('reads the answer %s as a refusal, not a break', status => {
    const refusal = new SignedUploadRetryError('no', status);
    expect(classifyUploadFailure(refusal, 'confirm')).toEqual({ kind: 'refused' });
    expect(classifyUploadFailure(refusal, undefined)).toEqual({ kind: 'refused' });
  });

  it('knows that nothing is stored when the server says so for the expired upload', () => {
    const expired = new SignedUploadRetryError('evidence_upload_expired', 409);
    expect(classifyUploadFailure(expired, undefined)).toEqual({ kind: 'notSent', answered: true });
  });

  it('claims nothing while it is too early to say that nothing was stored', () => {
    const closing = new SignedUploadRetryError('evidence_upload_closing', 500);
    expect(classifyUploadFailure(closing, 'confirm')).toEqual({ kind: 'unknown' });
  });

  it('keeps the end of the session apart from a refusal', () => {
    const signedOut = new SignedUploadRetryError('UNAUTHORIZED', 401);
    expect(classifyUploadFailure(signedOut, 'storage')).toEqual({ kind: 'signedOut' });
  });

  it('asks for another file only for a fault of the file', () => {
    const error = new SignedUploadRetryError('evidence_content_mismatch', 400);
    expect(classifyUploadFailure(error, 'confirm')).toEqual({ kind: 'badFile', error });
  });

  it('refuses an upload that belongs to another case', () => {
    expect(classifyUploadFailure(new SignedUploadIdentityChangedError(), 'confirm')).toEqual({
      kind: 'refused',
    });
  });
});
