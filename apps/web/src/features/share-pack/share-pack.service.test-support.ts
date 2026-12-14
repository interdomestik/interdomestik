import { afterEach, beforeEach, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  insert: vi.fn(),
  select: vi.fn(),
  values: vi.fn(),
  withTenantContext: vi.fn(),
  resolveSharePackTenant: vi.fn(),
  findPack: vi.fn(),
  canShareAllDocuments: vi.fn(),
}));

vi.mock('@/app/api/documents/share-eligible-documents', () => ({
  canShareAllDocuments: hoisted.canShareAllDocuments,
}));

vi.mock('@interdomestik/database', () => ({
  resolveSharePackTenant: hoisted.resolveSharePackTenant,
  withTenantContext: (
    context: { tenantId: string },
    action: (tx: Record<string, unknown>) => Promise<unknown>
  ) => {
    hoisted.withTenantContext(context);
    return action({
      insert: hoisted.insert,
      query: {
        sharePacks: {
          findFirst: hoisted.findPack,
        },
      },
      select: hoisted.select,
    });
  },
}));

vi.mock('drizzle-orm', async importOriginal => ({
  ...(await importOriginal<typeof import('drizzle-orm')>()),
  isNull: (column: unknown) => ({ isNull: column }),
}));

vi.mock('@interdomestik/database/schema', () => ({
  documentAccessLog: {},
  documents: {
    id: 'documents.id',
    tenantId: 'documents.tenantId',
    deletedAt: 'documents.deletedAt',
  },
  sharePacks: {
    id: 'sharePacks.id',
    tenantId: 'sharePacks.tenantId',
    expiresAt: 'sharePacks.expiresAt',
    revokedAt: 'sharePacks.revokedAt',
  },
}));

const originalEnv = process.env;

beforeEach(() => {
  hoisted.insert.mockReturnValue({ values: hoisted.values });
  hoisted.values.mockResolvedValue(undefined);
  process.env = { ...originalEnv };
  process.env.SHARE_PACK_SECRET = 'test-share-secret';
  delete process.env.CI;
  delete process.env.PLAYWRIGHT;
  delete process.env.INTERDOMESTIK_AUTOMATED;
});

afterEach(() => {
  process.env = originalEnv;
  vi.clearAllMocks();
});

export { hoisted };
