import '@/test/member-acceptance.test-support';
import { afterEach, beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
  logAuditEvent: vi.fn(),
  createSignedUrl: vi.fn(),
  storageDownload: vi.fn(),
  dbSelect: vi.fn(),
}));
const { createSignedUrl, storageDownload } = hoisted;

vi.mock('@/lib/auth', () => ({
  auth: {
    api: {
      getSession: hoisted.getSession,
    },
  },
}));

vi.mock('@/lib/rate-limit', () => ({
  enforceRateLimit: hoisted.enforceRateLimit,
}));

vi.mock('@/lib/audit', () => ({
  logAuditEvent: hoisted.logAuditEvent,
}));

const mockSelectChain = {
  from: vi.fn().mockReturnThis(),
  leftJoin: vi.fn().mockReturnThis(),
  where: vi.fn().mockResolvedValue([]),
};

function mockLegacyDocumentAccess(uploadedBy = 'user-1'): void {
  mockSelectChain.where.mockResolvedValueOnce([]).mockResolvedValueOnce([
    {
      doc: {
        id: 'doc-1',
        claimId: 'claim-1',
        bucket: 'claim-evidence',
        filePath: 'pii/tenants/tenant_mk/claims/claim-1/file.pdf',
        uploadedBy,
        name: 'file.pdf',
        fileType: 'application/pdf',
        fileSize: 123,
      },
      claimOwnerId: 'user-1',
    },
  ]);
}

vi.mock('@interdomestik/database', () => ({
  withTenantContext: vi.fn((_context, action) => action({ select: hoisted.dbSelect })),
  db: {
    select: hoisted.dbSelect,
  },
  documents: { id: 'id', tenantId: 'tenant_id' },
  claimDocuments: { tenantId: 'claim_documents.tenant_id' },
  claims: { userId: 'user_id' },
  createAdminClient: () => ({
    storage: {
      from: () => ({
        createSignedUrl,
        download: storageDownload,
      }),
    },
  }),
}));

vi.mock('drizzle-orm', async importOriginal => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();

  return {
    ...actual,
    eq: vi.fn(),
    and: vi.fn(),
    relations: vi.fn(),
  };
});

beforeEach(() => {
  vi.clearAllMocks();

  hoisted.enforceRateLimit.mockResolvedValue(null);
  hoisted.dbSelect.mockReturnValue(mockSelectChain);
  mockSelectChain.from.mockReturnThis();
  mockSelectChain.leftJoin.mockReturnThis();
  mockSelectChain.where.mockReset().mockResolvedValue([]);

  createSignedUrl.mockResolvedValue({
    data: { signedUrl: 'https://signed.example.com/file' },
    error: null,
  });
  storageDownload.mockResolvedValue({ data: new Blob(['evidence']), error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

export { hoisted, mockLegacyDocumentAccess, mockSelectChain };
