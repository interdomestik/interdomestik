import { inspect } from 'node:util';
import { expect, it, vi } from 'vitest';
import {
  mocks,
  fileName,
  entityId,
  mimeType,
  rawType,
  path,
  token,
  address,
  providerMessage,
  providerError,
  caseId,
  uuid,
  nanoid,
  bucket,
  fileSize,
  signLegacy,
  runSharedSigner,
  confirmInitial,
  confirmAssigned,
  accessDocument,
  failLegacyIntent,
  failAuditFallback,
  recordDocument,
} from './upload-log-privacy.test-support';

const signingFailure = { ok: false, status: 500, error: 'Failed to create signed upload URL' };
const sharedFailure = { success: false, status: 500, error: 'evidence_upload_failed' };
const verifyFailure = { success: false, status: 500, error: 'Failed to verify uploaded file' };
const evidence = { bucket, fileSize, fileType: mimeType };
const errorClass = { name: 'other' };

it.each([
  {
    label: 'legacy upload signing',
    run: async () => {
      mocks.sign.mockResolvedValue({ error: providerError });
      await expect(signLegacy(caseId)).resolves.toEqual(signingFailure);
    },
    context: { ...evidence, evidenceId: nanoid, claimId: caseId, error: errorClass },
  },
  {
    label: 'legacy upload intent',
    run: async () => {
      await expect(failLegacyIntent()).resolves.toEqual(signingFailure);
      expect(mocks.sign).not.toHaveBeenCalled();
    },
    context: { ...evidence, evidenceId: nanoid, error: errorClass },
  },
  {
    label: 'shared signing exception',
    run: async () => {
      mocks.sign.mockRejectedValue(providerError);
      await expect(runSharedSigner(caseId)).resolves.toEqual(sharedFailure);
    },
    context: { ...evidence, claimId: caseId, error: errorClass },
    signed: true,
  },
  {
    label: 'signature provider failure and retries',
    run: async () => {
      const error = Object.assign(new Error(`network failure: ${providerMessage}`), {
        name: 'ArtaDemi',
        code: token,
      });
      mocks.sign.mockResolvedValue({ error });
      await expect(runSharedSigner(caseId)).resolves.toEqual(sharedFailure);
      expect(mocks.sign).toHaveBeenCalledTimes(3);
    },
    context: { ...evidence, claimId: caseId, retryable: true, maxAttempts: 3, error: errorClass },
    signed: true,
    calls: 3,
  },
  {
    label: 'signature with a non-opaque case ID read from the database',
    run: async () => {
      mocks.sign.mockResolvedValue({ error: providerError });
      await expect(runSharedSigner(entityId)).resolves.toEqual(sharedFailure);
      expect(mocks.sign).toHaveBeenCalledOnce();
    },
    context: { ...evidence, retryable: false, error: errorClass },
    signed: true,
  },
  {
    label: 'initial object verification',
    run: async () => {
      mocks.list.mockResolvedValue({ error: providerError });
      await expect(confirmInitial()).rejects.toThrow(verifyFailure.error);
    },
    context: { ...evidence, evidenceId: nanoid, error: errorClass },
  },
  {
    label: 'assigned object verification',
    run: async () => {
      mocks.list.mockResolvedValue({ error: providerError });
      await expect(confirmAssigned()).resolves.toEqual(verifyFailure);
    },
    context: { ...evidence, evidenceId: uuid, claimId: caseId, error: errorClass },
  },
  {
    label: 'cross-tenant document audit failure',
    run: async () => {
      mocks.append.mockRejectedValue(providerError);
      await accessDocument();
      expect(mocks.audit).not.toHaveBeenCalled();
    },
    context: errorClass,
  },
  {
    label: 'audit wrapper fallback',
    run: async () => {
      await failAuditFallback();
      expect(mocks.audit).toHaveBeenCalledOnce();
    },
    context: errorClass,
  },
  ...[entityId, caseId].map(rawEntityId => ({
    label: `document upload breadcrumb (${rawEntityId})`,
    run: async () => {
      await expect(recordDocument(rawEntityId)).resolves.toMatchObject({ documentId: nanoid });
      expect(mocks.values).toHaveBeenCalledWith(
        expect.objectContaining({
          entityId: rawEntityId,
          fileName,
          mimeType: rawType,
        })
      );
    },
    context: { documentId: nanoid, entityType: 'claim', fileType: 'unknown', fileSize },
    breadcrumb: true,
  })),
])('$label keeps upload content out of diagnostics', async row => {
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const otherConsole = (['warn', 'log', 'info', 'debug'] as const).map(method =>
    vi.spyOn(console, method).mockImplementation(() => undefined)
  );
  await row.run();
  const observed = inspect(
    [
      consoleError.mock.calls,
      ...otherConsole.map(spy => spy.mock.calls),
      mocks.breadcrumb.mock.calls,
    ],
    { depth: null, breakLength: Infinity }
  );
  for (const sensitive of [
    fileName,
    rawType,
    entityId,
    path,
    address,
    'https://storage.example/signed/object',
    'pii/tenants/',
    token,
    providerMessage,
    'ArtaDemi',
  ]) {
    expect(observed).not.toContain(sensitive);
  }
  if ('breadcrumb' in row) {
    expect(mocks.breadcrumb).toHaveBeenCalledExactlyOnceWith({
      category: 'document.access',
      message: 'Document upload',
      level: 'info',
      data: row.context,
    });
    return;
  }
  expect(consoleError).toHaveBeenCalledTimes('calls' in row ? row.calls : 1);
  for (const [index, [, context]] of consoleError.mock.calls.entries()) {
    expect(context).toMatchObject(row.context);
    if ('signed' in row) {
      const [{ path: signedPath }] = mocks.sign.mock.calls[index];
      expect(context).toMatchObject({ evidenceId: signedPath.split('/').pop().slice(0, -4) });
    }
    if ('calls' in row) expect(context).toMatchObject({ attempt: index + 1 });
  }
});

it('waits for signing and returns the canonical type on success', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const signed = { data: { token, signedUrl: address }, error: null };
  let finishSigning: (outcome: typeof signed) => void = () => {};
  mocks.sign.mockReturnValue(
    new Promise<typeof signed>(resolve => {
      finishSigning = resolve;
    })
  );

  const pending = signLegacy(caseId);
  await vi.waitFor(() => expect(mocks.sign).toHaveBeenCalledOnce());
  expect(logged).not.toHaveBeenCalled();
  finishSigning(signed);

  await expect(pending).resolves.toMatchObject({
    ok: true,
    body: { upload: { id: nanoid, mimeType, signedUrl: address } },
  });
  expect(logged).not.toHaveBeenCalled();
});

it('keeps an empty signing response a generic failure', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  mocks.sign.mockResolvedValue({ data: null, error: null });

  await expect(signLegacy(caseId)).resolves.toEqual(signingFailure);
  expect(logged).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
    ...evidence,
    claimId: caseId,
    evidenceId: nanoid,
    error: errorClass,
  });
});

it('refuses a changed account before entering signing', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined);

  await expect(signLegacy(caseId, 'member-2')).resolves.toEqual({
    ok: false,
    status: 403,
    error: 'Forbidden',
  });
  expect(mocks.sign).not.toHaveBeenCalled();
  expect(logged).not.toHaveBeenCalled();
});
