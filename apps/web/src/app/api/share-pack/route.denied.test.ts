import { randomUUID } from 'node:crypto';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import jwt from 'jsonwebtoken';
import { beforeEach, expect, it, vi } from 'vitest';
import { GET } from './route';

// The real route, core and token check; only the database and the access log are replaced.
const mocks = vi.hoisted(() => ({
  logAuditEvent: vi.fn(),
  resolvePack: vi.fn(),
  withTenantAuthority: vi.fn(),
}));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: vi.fn().mockResolvedValue(null) }));
vi.mock('@interdomestik/database', async load => ({
  ...(await load<typeof import('@interdomestik/database')>()),
  resolveSharePackTenant: mocks.resolvePack,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: mocks.withTenantAuthority,
}));
vi.mock('@/features/share-pack/share-pack.service', async load => ({
  ...(await load<typeof import('@/features/share-pack/share-pack.service')>()),
  logAuditEvent: mocks.logAuditEvent,
}));

const secret = randomUUID();
const pack = { packId: 'pack-1', tenantId: 'tenant-1' };
const read = (token: string) =>
  new Request(`http://localhost:3000/api/share-pack?token=${encodeURIComponent(token)}`);

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('SHARE_PACK_SECRET', secret);
  mocks.resolvePack.mockResolvedValue({
    tenantId: 'tenant-1',
    authority: mintTestTenantAuthority('tenant-1'),
  });
  mocks.withTenantAuthority
    .mockReset()
    .mockResolvedValueOnce({ id: 'pack-1', expiresAt: new Date('2999-01-01T00:00:00.000Z') })
    .mockResolvedValueOnce([{ id: 'doc-1', fileName: 'a.pdf', mimeType: 'application/pdf' }]);
});

it('refuses a token signed with another secret before any pack read or access log', async () => {
  const response = await GET(read(jwt.sign(pack, randomUUID(), { expiresIn: '1h' })));
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: 'Pack not found, expired, or revoked' });
  expect(mocks.resolvePack).not.toHaveBeenCalled();
  expect(mocks.withTenantAuthority).not.toHaveBeenCalled();
  expect(mocks.logAuditEvent).not.toHaveBeenCalled();
});

it('returns the pack and logs the access for a token signed with the configured secret', async () => {
  const response = await GET(read(jwt.sign(pack, secret, { expiresIn: '1h' })));
  expect(response.status).toBe(200);
  expect(mocks.resolvePack).toHaveBeenCalledOnce();
  expect(mocks.logAuditEvent).toHaveBeenCalledOnce();
});
