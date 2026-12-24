import '@/test/member-acceptance.test-support';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  getSession: vi.fn(),
  enforceRateLimit: vi.fn(),
  logAuditEvent: vi.fn(),
  storageDownload: vi.fn(),
  dbSelect: vi.fn(),
  setTag: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: { api: { getSession: hoisted.getSession } } }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: hoisted.enforceRateLimit }));
vi.mock('@/lib/audit', () => ({ logAuditEvent: hoisted.logAuditEvent }));
vi.mock('@sentry/nextjs', () => ({ setTag: hoisted.setTag }));

const mockSelectChain = {
  from: vi.fn().mockReturnThis(),
  leftJoin: vi.fn().mockReturnThis(),
  where: vi.fn().mockResolvedValue([]),
};

vi.mock('@interdomestik/database', () => ({
  withTenantContext: vi.fn(async (_context, action) => action({ select: hoisted.dbSelect })),
  db: { select: hoisted.dbSelect },
  documents: { id: 'id', tenantId: 'tenant_id' },
  claimDocuments: { tenantId: 'claim_documents.tenant_id' },
  claims: { userId: 'user_id' },
  createAdminClient: () => ({ storage: { from: () => ({ download: hoisted.storageDownload }) } }),
}));

vi.mock('drizzle-orm', async importOriginal => {
  const actual = await importOriginal<typeof import('drizzle-orm')>();
  return { ...actual, and: vi.fn(), eq: vi.fn(), relations: vi.fn() };
});

import { GET } from './route';

/** The audit row was written under the session authority of this tenant. */
const auditTenant = (tenantId: string) =>
  expect.toSatisfy(
    (authority: TenantAuthority) => readTenantAuthority(authority).tenantId === tenantId
  );

const claimDocument = {
  bucket: 'claim-evidence',
  claimId: 'claim-1',
  filePath: 'pii/tenants/tenant_access/claims/claim-1/file.pdf',
  fileSize: 123,
  fileType: 'application/pdf',
  id: 'doc-1',
  name: 'file.pdf',
  uploadedBy: 'someone-else',
};

describe('GET /api/documents/[id]/download access tenant audit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.enforceRateLimit.mockResolvedValue(null);
    hoisted.dbSelect.mockReturnValue(mockSelectChain);
    mockSelectChain.from.mockReturnThis();
    mockSelectChain.leftJoin.mockReturnThis();
    mockSelectChain.where.mockResolvedValue([]);
    hoisted.storageDownload.mockResolvedValue({
      data: new Blob(['hello'], { type: 'text/plain' }),
      error: null,
    });
  });

  it('uses access tenant for allowed download audit records', async () => {
    hoisted.getSession.mockResolvedValue({
      user: {
        accessTenantId: 'tenant_access',
        id: 'user-1',
        role: 'user',
        tenantId: 'tenant_legal_compat',
      },
    });
    mockSelectChain.where.mockResolvedValueOnce([]).mockResolvedValueOnce([
      {
        claimOwnerId: 'user-1',
        doc: claimDocument,
      },
    ]);

    const request = new Request('http://localhost:3000/api/documents/doc-1/download');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });

    expect(response.status).toBe(200);
    expect(hoisted.logAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'document.download',
        authority: auditTenant('tenant_access'),
      })
    );
    expect(hoisted.logAuditEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ authority: auditTenant('tenant_legal_compat') })
    );
  });

  it.each([
    ['branch_manager', false],
    ['user', true],
  ])('audits a denied %s download only under its access tenant', async (role, readsMetadata) => {
    hoisted.getSession.mockResolvedValue({
      user: {
        accessTenantId: 'tenant_access',
        id: 'user-1',
        role,
        tenantId: 'tenant_legal_compat',
      },
    });
    if (readsMetadata) {
      mockSelectChain.where
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([{ claimOwnerId: 'other-user', doc: claimDocument }]);
    }

    const request = new Request('http://localhost:3000/api/documents/doc-1/download');
    const response = await GET(request, { params: Promise.resolve({ id: 'doc-1' }) });

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'Forbidden' });
    expect(hoisted.dbSelect.mock.calls.length > 0).toBe(readsMetadata);
    expect(hoisted.storageDownload).not.toHaveBeenCalled();
    expect(hoisted.logAuditEvent).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'document.forbidden',
        actorId: 'user-1',
        actorRole: role,
        authority: auditTenant('tenant_access'),
        entityId: 'doc-1',
      })
    );
  });
});
