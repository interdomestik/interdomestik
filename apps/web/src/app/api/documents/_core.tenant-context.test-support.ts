import '@/test/tenant-transaction.test-support';
import { beforeEach, expect, vi } from 'vitest';

// getDocumentAccessCore opens its tenant-bound transaction with the database package's
// withTenantContext; the test stands its runner in there.
const tenantContext = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock('@interdomestik/database', async importActual => ({
  ...(await importActual<typeof import('@interdomestik/database')>()),
  withTenantContext: tenantContext.run,
}));

vi.mock('./cross-tenant-document-lookup', () => ({ lookupCrossGrantDoc: vi.fn() }));
vi.mock('./durable-case-grants', () => ({ hasDurableCaseScopedDocumentGrant: vi.fn() }));

import { sessionAuthority } from './document-access.test-support';
import { getDocumentAccessCore, type DocumentAccessDeps } from './_core';
import { lookupCrossGrantDoc } from './cross-tenant-document-lookup';
import { hasDurableCaseScopedDocumentGrant } from './durable-case-grants';

type SelectChain = { leftJoin: () => SelectChain; where: () => Promise<unknown[]> };
type Session = Parameters<typeof getDocumentAccessCore>[0]['session'];

const tenantTx = { active: false, released: 0 };
const txDb = { select: vi.fn() };
const baseDb = {
  select: vi.fn(() => {
    throw new Error('base client used for a normal-tenant read');
  }),
};
const runner = tenantContext.run.mockImplementation(
  async (_context: unknown, action: (tx: never) => Promise<unknown>) => {
    tenantTx.active = true;
    try {
      return await action(txDb as never);
    } finally {
      tenantTx.active = false;
      tenantTx.released += 1;
    }
  }
);
const deps: DocumentAccessDeps = {
  db: baseDb as unknown as DocumentAccessDeps['db'],
  storage: { createSignedUrl: vi.fn(), download: vi.fn() },
};

function rowsWhileOpen(rows: unknown[]) {
  const chain: SelectChain = {
    leftJoin: () => chain,
    where: () => {
      // Normal-tenant reads must run while the tenant-bound transaction is still open.
      expect(tenantTx.active).toBe(true);
      return Promise.resolve(rows);
    },
  };
  return { from: () => chain };
}

function setupLocalReads(...results: unknown[][]) {
  txDb.select.mockReset().mockReturnValue(rowsWhileOpen([]));
  for (const rows of results) txDb.select.mockReturnValueOnce(rowsWhileOpen(rows));
}

function user(id: string, role: string): Session {
  return { user: { id, role, tenantId: 'tenant-a', branchId: 'branch-a' } };
}

function access(session: Session) {
  return getDocumentAccessCore({
    authority: sessionAuthority(session),
    deps,
    documentId: 'doc-1',
    mode: 'download',
    session,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  tenantTx.active = false;
  tenantTx.released = 0;
  vi.mocked(hasDurableCaseScopedDocumentGrant).mockResolvedValue(false);
  vi.mocked(lookupCrossGrantDoc).mockResolvedValue(null);
});

export { access, baseDb, deps, runner, setupLocalReads, tenantTx, txDb, user };
