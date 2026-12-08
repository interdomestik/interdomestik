// Shared setup for the claim document write context suites: module mocks, a staged tenant
// transaction and the canonical member and admin inputs.
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, vi } from 'vitest';

type StagedWrite = { table: string; values: Record<string, unknown> };
type QueryChain = {
  for: () => Promise<unknown[]>;
  from: () => QueryChain;
  limit: () => Promise<unknown[]>;
  where: () => QueryChain;
};

export const notifyAnswered = vi.hoisted(() => vi.fn());
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestAnsweredNotification: notifyAnswered,
}));

export const hoisted = vi.hoisted(() => {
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
  auditLog: hoisted.tables.auditLog,
  claimDocumentAiExtractionConsents: hoisted.tables.consents,
  claimDocuments: hoisted.tables.claimDocuments,
  claimInformationRequestEvidence: hoisted.tables.requestEvidence,
  claimInformationRequests: hoisted.tables.requests,
  claims: hoisted.tables.claims,
  // Exposed only so the tests prove metadata writes never use the ambient global client.
  db: { transaction: hoisted.globalTransaction },
  eq: (left: unknown, right: unknown) => ({ op: 'eq', left, right }),
  withTenantContext: hoisted.withTenantContext,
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

function createTx(staged: StagedWrite[]) {
  const write = async (table: string, values: Record<string, unknown>) => {
    if (hoisted.failTable.value === table) {
      throw new Error('new row violates row-level security policy');
    }
    staged.push({ table, values });
  };
  return {
    execute: () => Promise.resolve([]),
    select: vi.fn(() => {
      const rows = hoisted.selectRows.shift() ?? [];
      const chain: QueryChain = {
        for: async () => rows,
        from: () => chain,
        limit: async () => rows,
        where: () => chain,
      };
      return chain;
    }),
    insert: vi.fn((target: { tableName: string }) => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoNothing: () => ({
          returning: async () => {
            await write(target.tableName, values);
            return [{ id: values.id }];
          },
        }),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) =>
          write(target.tableName, values).then(resolve, reject),
      }),
    })),
  };
}

/** Registers the per-test reset: a fresh staged transaction that commits only on success. */
export function useClaimDocumentWriteContext() {
  beforeEach(() => {
    vi.clearAllMocks();
    hoisted.committed.length = 0;
    hoisted.contexts.length = 0;
    hoisted.failTable.value = null;
    hoisted.selectRows.length = 0;
    hoisted.selectRows.push([CLAIM_ROW]);
    // Mirrors a real transaction: staged writes commit only when the callback resolves.
    hoisted.withTenantContext.mockImplementation(
      async (context: unknown, action: (tx: unknown) => Promise<unknown>) => {
        hoisted.contexts.push(context);
        const staged: StagedWrite[] = [];
        const result = await action(createTx(staged));
        hoisted.committed.push(...staged);
        return result;
      }
    );
  });
}
