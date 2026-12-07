import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => {
  const deleteWhere = vi.fn();
  const deleteFrom = vi.fn(() => ({ where: deleteWhere }));
  const updateReturning = vi.fn();
  const updateWhere = vi.fn();
  const updateWhereReturning = vi.fn(() => ({ returning: updateReturning }));
  const updateSet = vi.fn(() => ({ where: updateWhereReturning }));
  const update = vi.fn(() => ({ set: updateSet }));
  const tx = { delete: deleteFrom, update };

  return {
    and: vi.fn((...conditions: unknown[]) => ({ conditions, op: 'and' })),
    withTenantContext: vi.fn(async (_context: unknown, callback: (txArg: typeof tx) => unknown) =>
      callback(tx)
    ),
    deleteFrom,
    deleteWhere,
    eq: vi.fn((left: unknown, right: unknown) => ({ left, right, op: 'eq' })),
    inArray: vi.fn((field: unknown, values: unknown[]) => ({ field, op: 'inArray', values })),
    logAuditEvent: vi.fn(),
    tx,
    update,
    updateReturning,
    updateSet,
    updateWhere,
    updateWhereReturning,
  };
});

vi.mock('@interdomestik/database', () => ({ withTenantContext: mocks.withTenantContext }));
vi.mock('@interdomestik/database/schema', () => ({
  aiRuns: {
    completedAt: 'ai_runs.completed_at',
    documentId: 'ai_runs.document_id',
    entityType: 'ai_runs.entity_type',
    errorCode: 'ai_runs.error_code',
    errorMessage: 'ai_runs.error_message',
    outputJson: 'ai_runs.output_json',
    requestJson: 'ai_runs.request_json',
    responseJson: 'ai_runs.response_json',
    status: 'ai_runs.status',
    tenantId: 'ai_runs.tenant_id',
  },
  documentExtractions: {
    documentId: 'document_extractions.document_id',
    tenantId: 'document_extractions.tenant_id',
  },
  documents: {
    deletedAt: 'documents.deleted_at',
    deletedBy: 'documents.deleted_by',
    entityId: 'documents.entity_id',
    entityType: 'documents.entity_type',
    id: 'documents.id',
    tenantId: 'documents.tenant_id',
  },
  policies: {
    analysisJson: 'policies.analysis_json',
    id: 'policies.id',
    policyNumber: 'policies.policy_number',
    provider: 'policies.provider',
    tenantId: 'policies.tenant_id',
  },
}));
vi.mock('drizzle-orm', () => ({
  and: mocks.and,
  eq: mocks.eq,
  inArray: mocks.inArray,
}));
vi.mock('./audit', () => ({ logAuditEvent: mocks.logAuditEvent }));

import { softDeleteDocument } from './document-lifecycle';

describe('softDeleteDocument', () => {
  beforeEach(() => vi.clearAllMocks());

  it('refuses an unregistered authority before touching the tenant or audit', async () => {
    await expect(
      softDeleteDocument({
        authority: {} as TenantAuthority,
        documentId: 'doc-1',
        deletedBy: 'admin-1',
      })
    ).rejects.toThrow('Unrecognized tenant authority');

    expect(mocks.withTenantContext).not.toHaveBeenCalled();
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.deleteFrom).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('propagates a refused tenant transaction before touching the document or audit', async () => {
    const authority = mintTestTenantAuthority('tenant-1');
    const refusal = new Error('Tenant transaction refused');
    mocks.withTenantContext.mockRejectedValueOnce(refusal);

    await expect(
      softDeleteDocument({ authority, documentId: 'doc-1', deletedBy: 'admin-1' })
    ).rejects.toBe(refusal);

    expect(mocks.withTenantContext).toHaveBeenCalledExactlyOnceWith(
      authority,
      expect.any(Function)
    );
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.deleteFrom).not.toHaveBeenCalled();
    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
  });

  it('soft-deletes the document and clears AI-derived data for the tenant document', async () => {
    mocks.updateReturning.mockResolvedValue([{ entityType: 'policy', entityId: 'policy-1' }]);

    const authority = mintTestTenantAuthority('tenant-1');

    await softDeleteDocument({
      authority,
      documentId: 'doc-1',
      deletedBy: 'admin-1',
    });

    expect(mocks.withTenantContext).toHaveBeenCalledTimes(1);
    expect(mocks.withTenantContext).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(mocks.update).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        deletedAt: 'documents.deleted_at',
        deletedBy: 'documents.deleted_by',
        id: 'documents.id',
        tenantId: 'documents.tenant_id',
      })
    );
    expect(mocks.update).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ documentId: 'ai_runs.document_id' })
    );
    expect(mocks.updateSet).toHaveBeenNthCalledWith(2, {
      status: 'failed',
      completedAt: expect.any(Date),
      errorCode: 'document_ai_document_deleted',
      errorMessage: 'AI run skipped because the source document was deleted.',
      requestJson: {},
      outputJson: null,
      responseJson: null,
    });
    expect(mocks.updateSet).toHaveBeenNthCalledWith(
      3,
      expect.objectContaining({
        errorCode: 'claim_ai_document_deleted',
      })
    );
    expect(mocks.updateSet).toHaveBeenNthCalledWith(4, {
      requestJson: {},
      outputJson: null,
      responseJson: null,
    });
    expect(mocks.eq).toHaveBeenCalledWith('ai_runs.entity_type', 'claim');
    expect(mocks.inArray).toHaveBeenCalledWith('ai_runs.status', [
      'queued',
      'processing',
      'in_progress',
    ]);
    expect(mocks.deleteFrom).toHaveBeenCalledWith({
      documentId: 'document_extractions.document_id',
      tenantId: 'document_extractions.tenant_id',
    });
    expect(mocks.updateSet).toHaveBeenLastCalledWith({
      analysisJson: {},
      provider: null,
      policyNumber: null,
    });
    expect(mocks.logAuditEvent).toHaveBeenCalledWith({
      authority,
      documentId: 'doc-1',
      accessType: 'delete',
      accessedBy: 'admin-1',
    });
  });
});
