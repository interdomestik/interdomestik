import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimUploadRefusal, ClaimUploadClosingError } from './claim-document-upload-conflict';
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
const closing = 'evidence_upload_closing';
const start = new Date('2026-12-24T10:00:00.000Z');
/** The signed end is 15 minutes after the start, and "expired" is said 5 minutes later. */
const END = start.getTime() + 15 * 60_000;
const MARGIN = 5 * 60_000;
const clock = (time: number) => vi.setSystemTime(time);

type Sender = 'member' | 'admin';

const sessionAuthority = (role: Sender) =>
  mintTestTenantAuthority('tenant-1', { userId: `${role}-1`, role, purpose: 'session' });

function upload(fileId: string, sender: Sender = 'member') {
  const doc = {
    actorId: `${sender}-1`,
    actorRole: sender,
    userId: `${sender}-1`,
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
  return async (change = {}) => {
    // Every request has the authority of its own session.
    const request = { ...doc, ...change, authority: sessionAuthority(sender) };
    try {
      const checked = await validateConfirmedClaimUpload({
        ...request,
        confirmation: { ...confirmation, ...change },
      });
      if (!checked.success) return checked.error;
      if (checked.replayed) return 'replayed';
      const { uploadExpiresAt } = checked;
      await persistClaimDocumentAndQueueWorkflows({ ...request, uploadExpiresAt });
      return 'stored';
    } catch (error) {
      const refusal = claimUploadRefusal(error);
      if (!refusal) throw error;
      return refusal.error;
    }
  };
}

/** A confirmation that began in time and waits for the bytes of the file. */
async function hold(confirm: () => Promise<string>) {
  let release!: () => void;
  const bytes = new Promise<Uint8Array>(resolve => {
    release = () => resolve(pdf);
  });
  m.prefix.mockImplementationOnce(() => bytes);
  clock(END - 1000);
  const held = confirm();
  await vi.waitFor(() => expect(m.prefix).toHaveBeenCalledOnce());
  return () => {
    release();
    return held;
  };
}

const stored = () => (fake.state.committed.claim_documents ?? []).map(({ id }) => id);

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

describe.each(['member', 'admin'] as const)('the end of an upload of the %s', sender => {
  // [when the retry asks, where the clock is set back to]
  it.each([
    ['a moment after the end', END + 1, END - 1],
    ['at the last moment of the margin', END + MARGIN, END],
  ])('keeps the id when the clock steps back after a retry %s', async (_label, asked, back) => {
    const confirm = upload('file-1', sender);
    const finish = await hold(confirm);
    clock(asked);
    expect(await confirm()).toBe(closing);
    clock(back);
    expect(await finish()).toBe('stored');
    // Nobody was told "not sent", so the next press asks about the same id and finds it.
    expect(await confirm()).toBe('replayed');
    expect(stored()).toEqual(['file-1']);
  });

  it.each([END + 1, END + MARGIN])('stores nothing after the end (%s)', async time => {
    const confirm = upload('file-1', sender);
    const finish = await hold(confirm);
    clock(time);
    expect(await finish()).toBe(closing);
    expect(await confirm()).toBe(closing);
    expect(stored()).toEqual([]);
  });

  it('stays closed after "expired" when the clock steps back by the whole margin', async () => {
    const confirm = upload('file-1', sender);
    const finish = await hold(confirm);
    clock(END + MARGIN + 1);
    expect(await confirm()).toBe(expired);
    expect(await upload('file-2', sender)()).toBe('stored');
    clock(END + 1);
    expect(await finish()).toBe(closing);
    expect(await confirm()).toBe(closing);
    clock(END + MARGIN + 1);
    expect(await confirm()).toBe(expired);
    expect(stored()).toEqual(['file-2']);
  });

  it('refuses a held confirmation that ends after the margin', async () => {
    const finish = await hold(upload('file-1', sender));
    clock(END + MARGIN + 1);
    expect(await finish()).toBe(expired);
    expect(stored()).toEqual([]);
  });

  it.each([END + 1, END + MARGIN, END + MARGIN + 1])(
    'answers with the document that was stored in time (%s)',
    async time => {
      const confirm = upload('file-1', sender);
      expect(await confirm()).toBe('stored');
      clock(time);
      expect(await confirm()).toBe('replayed');
      // The id does not speak for a document of another name.
      expect(await confirm({ originalName: 'other.pdf' })).toMatch(/^Upload changed/);
      expect(stored()).toEqual(['file-1']);
    }
  );
});

it('leaves open what became of the upload while it is closing', () => {
  expect(claimUploadRefusal(new ClaimUploadClosingError())).toEqual({
    success: false,
    error: closing,
    status: 500,
  });
});
