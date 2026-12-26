import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getReplayFixture } from './claim-document-write-replay-fixture';
import {
  createClaimUploadIntentToken,
  persistClaimDocumentAndQueueWorkflows,
  validateConfirmedClaimUpload,
} from './shared-upload';
import { buildEvidenceStoragePath } from './storage-path';

const m = vi.hoisted(() => ({ prefix: vi.fn(), list: vi.fn() }));
vi.mock('@/lib/storage/object-prefix', () => ({ readTenantObjectPrefix: m.prefix }));
vi.mock('@/lib/storage/service-role', () => ({
  usesDeterministicE2EStorage: () => false,
  listTenantObjectsForSingleFile: m.list,
}));

const fake = getReplayFixture();
const pdf = new TextEncoder().encode('%PDF-1.7');
const expired = 'evidence_upload_expired';
const start = new Date('2026-12-24T10:00:00.000Z');
const justInTime = new Date('2026-12-24T10:14:59.000Z');
const afterTheExpiry = new Date('2026-12-24T10:15:00.001Z');

const sessionAuthority = () =>
  mintTestTenantAuthority('tenant-1', { userId: 'member-1', role: 'member', purpose: 'session' });

function upload(fileId: string) {
  const doc = {
    actorId: 'member-1',
    actorRole: 'member',
    userId: 'member-1',
    tenantId: 'tenant-1',
    claimId: 'claim-1',
    fileId,
    fileSize: 1024,
    mimeType: 'application/pdf',
    originalName: 'file.pdf',
    category: 'evidence' as const,
    bucket: 'claim-evidence',
    resolvedBucket: 'claim-evidence',
    storagePath: buildEvidenceStoragePath({
      bucket: 'claim-evidence',
      claimId: 'claim-1',
      fileId,
      fileName: 'file.pdf',
      shape: 'assigned',
      tenantId: 'tenant-1',
    }),
    logPrefix: '[test]',
  };
  const confirmation = { ...doc, uploadIntentToken: createClaimUploadIntentToken(doc) };
  /** The two steps of a confirmation as both upload actions take them. */
  return async () => {
    // Every request has the authority of its own session.
    const request = { ...doc, authority: sessionAuthority() };
    const checked = await validateConfirmedClaimUpload({ ...request, confirmation });
    if (!checked.success) return checked.error;
    if (checked.replayed) return 'replayed';
    const { uploadExpiresAt } = checked;
    await persistClaimDocumentAndQueueWorkflows({ ...request, uploadExpiresAt });
    return 'stored';
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('CLAIM_UPLOAD_INTENT_SECRET', 'test-upload-intent-secret-value-123456');
  vi.useFakeTimers({ toFake: ['Date'], now: start });
  fake.state.committed = {
    claims: [{ id: 'claim-1', tenantId: 'tenant-1', userId: 'member-1' }],
  };
  fake.state.tail = Promise.resolve();
  m.prefix.mockResolvedValue(pdf);
  m.list.mockImplementation(({ path }: { path: string }) =>
    Promise.resolve({
      data: [
        { name: path.split('/').at(-1), metadata: { size: 1024, mimetype: 'application/pdf' } },
      ],
      error: null,
    })
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

it('stores one document when a held confirmation ends after the retry was told "expired"', async () => {
  const confirm = upload('file-1');
  let release!: (bytes: Uint8Array) => void;
  m.prefix.mockImplementationOnce(
    () =>
      new Promise<Uint8Array>(resolve => {
        release = resolve;
      })
  );
  vi.setSystemTime(justInTime);
  const held = confirm();
  await vi.waitFor(() => expect(m.prefix).toHaveBeenCalledOnce());

  vi.setSystemTime(afterTheExpiry);
  expect(await confirm()).toBe(expired);
  release(pdf);
  await expect(held).rejects.toThrow(expired);
  expect(fake.state.committed.claim_documents ?? []).toHaveLength(0);

  // The member was told "not sent"; the next press is a new upload, and the only one stored.
  expect(await upload('file-2')()).toBe('stored');
  expect(await confirm()).toBe(expired);
  expect(fake.state.committed.claim_documents).toMatchObject([{ id: 'file-2' }]);
});

it('answers the retry with the stored document when the confirmation came first', async () => {
  const confirm = upload('file-1');
  expect(await confirm()).toBe('stored');
  vi.setSystemTime(afterTheExpiry);
  expect(await confirm()).toBe('replayed');
  expect(fake.state.committed.claim_documents).toMatchObject([{ id: 'file-1' }]);
});
