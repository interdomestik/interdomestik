// Shared setup for the claim document write context suites: module mocks, a staged tenant
// transaction and the canonical member and admin inputs.
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { QueryPromise } from 'drizzle-orm';
import { beforeEach, vi } from 'vitest';

type StagedWrite = { table: string; values: Record<string, unknown> };
type QueryChain = {
  for: () => Promise<unknown[]>;
  from: () => QueryChain;
  limit: () => Promise<unknown[]>;
  where: () => QueryChain;
};

const notifyAnsweredMocks = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestAnsweredNotification: notifyAnsweredMocks,
}));

const hoistedMocks = vi.hoisted(() => {
  const table = (tableName: string, columns: string[]) => ({
    tableName,
    ...Object.fromEntries(columns.map(column => [column, `${tableName}.${column}`])),
  });
  return {
    committed: [] as Array<{ table: string; values: Record<string, unknown> }>,
    contexts: [] as unknown[],
    failTable: { value: null as string | null },
    globalTransaction: vi.fn(),
    selectRows: [] as unknown[][],
    tables: {
      auditLog: table('audit_log', []),
      claimDocuments: table('claim_documents', ['id', 'tenantId', 'claimId']),
      claims: table('claims', ['id', 'tenantId', 'userId']),
      consents: table('claim_document_ai_extraction_consents', []),
      requestEvidence: table('claim_information_request_evidence', [
        'requestId',
        'documentId',
        'tenantId',
        'claimId',
      ]),
      requests: table('claim_information_requests', ['id', 'claimId', 'tenantId', 'status']),
    },
    withTenantContext: vi.fn(),
  };
});

vi.mock('@interdomestik/database', () => ({
  and: (...args: unknown[]) => ({ op: 'and', args }),
  auditLog: hoistedMocks.tables.auditLog,
  claimDocumentAiExtractionConsents: hoistedMocks.tables.consents,
  claimDocuments: hoistedMocks.tables.claimDocuments,
  claimInformationRequestEvidence: hoistedMocks.tables.requestEvidence,
  claimInformationRequests: hoistedMocks.tables.requests,
  claims: hoistedMocks.tables.claims,
  // Exposed only so the tests prove metadata writes never use the ambient global client.
  db: { transaction: hoistedMocks.globalTransaction },
  eq: (left: unknown, right: unknown) => ({ op: 'eq', left, right }),
  withTenantContext: hoistedMocks.withTenantContext,
}));

import type { persistClaimDocumentMetadata } from './claim-document-write';

type PersistParams = Parameters<typeof persistClaimDocumentMetadata>[0];

export const authority = mintTestTenantAuthority('tenant-1', {
  userId: 'member-1',
  role: 'member',
  purpose: 'session',
});
export const adminAuthority = mintTestTenantAuthority('tenant-1', {
  userId: 'admin-1',
  role: 'admin',
});
export const CLAIM_ROW = { tenantId: 'tenant-1', userId: 'member-1' };
export const REQUEST_ID = '00000000-0000-4000-8000-000000000001';
const STORAGE_PATH = 'pii/tenants/tenant-1/claims/claim-1/doc-1.pdf';
const CONSENT = {
  granted: true,
  locale: 'en',
  privacyVersion: 'privacy-2026-05',
  sourceSurface: 'member_claim_evidence_upload',
};
export const MEMBER_WITH_CONSENT = { actorRole: 'member', aiExtractionConsent: CONSENT } as const;
export const DOCUMENT_VALUES = {
  id: 'doc-1',
  tenantId: 'tenant-1',
  claimId: 'claim-1',
  name: 'evidence.pdf',
  filePath: STORAGE_PATH,
  fileType: 'application/pdf',
  fileSize: 1024,
  bucket: 'claim-evidence',
  category: 'evidence',
  uploadedBy: 'member-1',
};

export function params(overrides: Partial<PersistParams> = {}): PersistParams {
  return {
    authority,
    category: 'evidence',
    claimId: 'claim-1',
    fileId: 'doc-1',
    fileSize: 1024,
    logPrefix: '[test]',
    mimeType: 'application/pdf',
    originalName: 'evidence.pdf',
    resolvedBucket: 'claim-evidence',
    storagePath: STORAGE_PATH,
    tenantId: 'tenant-1',
    userId: 'member-1',
    ...overrides,
  };
}

class StagedInsert extends QueryPromise<void> {
  constructor(
    private readonly write: () => void,
    private readonly id: unknown
  ) {
    super();
  }

  execute() {
    return new Promise<void>(resolve => {
      this.write();
      resolve();
    });
  }

  onConflictDoNothing() {
    return { returning: () => this.execute().then(() => [{ id: this.id }]) };
  }
}

function createTx(staged: StagedWrite[]) {
  const write = (table: string, values: Record<string, unknown>) => {
    if (hoistedMocks.failTable.value === table) {
      throw new Error('new row violates row-level security policy');
    }
    staged.push({ table, values });
  };
  return {
    execute: () => Promise.resolve([]),
    select: vi.fn(() => {
      const rows = hoistedMocks.selectRows.shift() ?? [];
      const chain: QueryChain = {
        for: () => Promise.resolve(rows),
        from: () => chain,
        limit: () => Promise.resolve(rows),
        where: () => chain,
      };
      return chain;
    }),
    insert: vi.fn((target: { tableName: string }) => ({
      values: (values: Record<string, unknown>) =>
        new StagedInsert(() => write(target.tableName, values), values.id),
    })),
  };
}

/** Registers the per-test reset: a fresh staged transaction that commits only on success. */
export function useClaimDocumentWriteContext() {
  beforeEach(() => {
    vi.clearAllMocks();
    hoistedMocks.committed.length = 0;
    hoistedMocks.contexts.length = 0;
    hoistedMocks.failTable.value = null;
    hoistedMocks.selectRows.length = 0;
    hoistedMocks.selectRows.push([CLAIM_ROW]);
    // Mirrors a real transaction: staged writes commit only when the callback resolves.
    hoistedMocks.withTenantContext.mockImplementation(
      async (context: unknown, action: (tx: unknown) => Promise<unknown>) => {
        hoistedMocks.contexts.push(context);
        const staged: StagedWrite[] = [];
        const result = await action(createTx(staged));
        hoistedMocks.committed.push(...staged);
        return result;
      }
    );
  });
}

// vi.hoisted bindings cannot be exported directly; these aliases are the shared handles.
export const notifyAnswered = notifyAnsweredMocks;
export const hoisted = hoistedMocks;
